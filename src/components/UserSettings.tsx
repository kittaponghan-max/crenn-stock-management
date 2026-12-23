import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  Plus, 
  Trash2, 
  Edit2, 
  Shield, 
  User, 
  Key, 
  Save, 
  X, 
  AlertCircle, 
  Bell, 
  Send, 
  Users, 
  Settings,
  Pencil,
  BookOpen,
  Loader2,
  CheckCircle2,
  RotateCcw,
  Globe,
  Calendar,
  Search,
  Eye,
  EyeOff,
  Copy,
  Check
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import {
  DEFAULT_DISCORD_NOTIFY_SETTINGS,
  normalizeDiscordSettings,
  NOTIFICATION_EVENT_GROUPS,
} from '../lib/discordNotify';
import {
  DEFAULT_TELEGRAM_NOTIFY_SETTINGS,
  TELEGRAM_STORAGE_KEY,
  TelegramNotifySettings,
  TelegramDetectedChat,
  normalizeTelegramSettings,
  sendTelegramTestMessage,
  detectTelegramChats,
} from '../lib/telegramNotify';
import { UserRole } from './LoginForm';
import { AppUser, AppPermissions, Branch, EmploymentStatus } from '../types';
import { SaveButton, useSaveState } from './ui';
import {
  PagePermission,
  UserPermissions,
  applyRoleDefaults,
  normalizePermissions,
  normalizeRoleTemplatesMap,
  buildSavePermissions,
  canViewPage,
  isReadOnlyPage,
} from '../utils/permissions';
import {
  AnnualLeaveQuotasByYear,
  YearLeaveQuotasMap,
  EmployeeAnnualLeaveQuota,
  DEFAULT_ANNUAL_LEAVE_QUOTA,
  STANDARD_LEAVE_QUOTA_YEARS,
  fetchAnnualLeaveQuotas,
  saveAnnualLeaveQuotas,
  getEmployeeQuotaForYear,
  getEmployeeBirthDate,
  isBirthdayPassedInYear,
  parseBirthMonthDay,
  sanitizeQuotaNumbers,
  normalizeBranchKey,
} from '../utils/leaveQuotas';

export type { PagePermission, UserPermissions };
export { applyRoleDefaults, normalizePermissions, buildSavePermissions };

interface PermissionGroup {
  id: string;
  name: string;
  items: {
    key: keyof UserPermissions;
    name: string;
    icon: string;
    isSubItem?: boolean;
  }[];
}

const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    id: 'general',
    name: 'GROUP 1: ทั่วไป (GENERAL)',
    items: [
      { key: 'dashboard', name: 'หน้าหลัก / Dashboard', icon: '🏠' },
      { key: 'dailySales', name: 'บันทึกยอดขายประจำวัน (Daily Sales)', icon: '📖' },
      { key: 'dailyBakery', name: 'บันทึกจำนวนขนมประจำวัน (Daily Bakery)', icon: '🧁' },
    ]
  },
  {
    id: 'bar',
    name: 'GROUP 2: 🍹 วัตถุดิบบาร์ (Bar)',
    items: [
      { key: 'bar_stock', name: 'สรุป Stock บาร์', icon: '📦' },
      { key: 'bar_receiving', name: 'รายงานตรวจรับวัตถุดิบ บาร์', icon: '📦' },
      { key: 'bar_stockcount', name: 'รายงานตรวจนับสต็อก บาร์', icon: '📋' },
      { key: 'bar_waste', name: 'รายงาน Waste/ของเสีย บาร์', icon: '🗑️' },
      { key: 'bar_checkin', name: 'Check-in & Check-out บาร์', icon: '✅' },
      { key: 'bar_coffeeWaste', name: 'รายงาน Waste เมล็ดกาแฟ', icon: '☕' },
    ]
  },
  {
    id: 'kitchen',
    name: 'GROUP 3: 🍳 วัตถุดิบครัว (Kitchen / Bakery)',
    items: [
      { key: 'kitchen_stock', name: 'สรุป Stock ครัว', icon: '📦' },
      { key: 'kitchen_receiving', name: 'รายงานตรวจรับวัตถุดิบ ครัว', icon: '📦' },
      { key: 'kitchen_stockcount', name: 'รายงานตรวจนับสต็อก ครัว', icon: '📋' },
      { key: 'kitchen_waste', name: 'รายงาน Waste/ของเสีย ครัว', icon: '🗑️' },
      { key: 'kitchen_checkin', name: 'Check-in & Check-out ครัว', icon: '✅' },
      { key: 'bakeryPlan', name: 'แผนงาน Bakery (Master Switch / หน้าหลัก)', icon: '🧁' },
      { key: 'bakeryPlan_production', name: 'แผนการผลิต (Production Plan)', icon: '🥐', isSubItem: true },
      { key: 'bakeryPlan_sales', name: 'แผนการขาย (Sales Forecast & Plan)', icon: '📈', isSubItem: true },
    ]
  },
  {
    id: 'reports',
    name: 'GROUP 4: 📊 รายงานรวม (Reports)',
    items: [
      { key: 'purchasing', name: 'Purchasing (รายการวัตถุดิบที่ต้องสั่งซื้อ)', icon: '🛒' },
      { key: 'orderedItems', name: 'Ordered Items (รายการวัตถุดิบที่สั่งซื้อแล้ว)', icon: '✅' },
      { key: 'maintenanceReport', name: 'รายงานบำรุงรักษาเครื่องมือ (Maintenance)', icon: '🔧' },
    ]
  },
  {
    id: 'history',
    name: 'GROUP 5: 🕐 ประวัติย้อนหลัง (History)',
    items: [
      { key: 'history_edit', name: 'ประวัติการแก้ไขข้อมูล (Audit Logs)', icon: '🕐' },
      { key: 'history_checkin', name: 'ประวัติ Check-in & Check-out', icon: '🕐' },
      { key: 'history_stock', name: 'ประวัตินับสต็อก', icon: '🕐' },
      { key: 'history_receiving', name: 'ประวัติการรับวัตถุดิบ', icon: '🕐' },
      { key: 'history_bakery', name: 'ประวัติแผนงาน Bakery', icon: '🕐' },
    ]
  },
  {
    id: 'admin',
    name: 'GROUP 6: ⚙️ Admin & Security',
    items: [
      { key: 'userSettings', name: 'User Security Settings (ตั้งค่าสิทธิ์และบัญชีผู้ใช้)', icon: '👤' },
    ]
  },
  {
    id: 'prodcalc',
    name: 'GROUP 7: 🧮 Sub-app: ProdCalc (คำนวณต้นทุนการผลิต)',
    items: [
      { key: 'prodcalc', name: 'เปิดใช้งาน Sub-app ProdCalc (Master Switch)', icon: '🧮' },
      { key: 'prodcalc_ingredients', name: 'วัตถุดิบ & Yield (Ingredient Pricing)', icon: '🧪', isSubItem: true },
      { key: 'prodcalc_recipes', name: 'สูตรอาหาร / สินค้า & คำนวณราคา (Recipes)', icon: '📖', isSubItem: true },
      { key: 'prodcalc_reports', name: 'รายงานต้นทุนการผลิต (Cost Reports)', icon: '📊', isSubItem: true },
    ]
  },
  {
    id: 'hellocrenn',
    name: 'GROUP 8: 📍 Sub-app: Hello, Crenn (GPS Time & Attendance)',
    items: [
      { key: 'hellocrenn', name: 'เปิดใช้งาน Sub-app Hello, Crenn (Master Switch)', icon: '📍' },
      { key: 'hellocrenn_dashboard', name: 'สแกนเวลา: ภาพรวมพนักงานทุกคน (Admin Dashboard)', icon: '📊' },
      { key: 'hellocrenn_scan', name: 'สแกนเวลาตนเอง (My GPS Auto Check-in)', icon: '📡' },
      { key: 'hellocrenn_history', name: 'ประวัติเข้า-ออกงาน (Attendance History)', icon: '🕒' },
      { key: 'hellocrenn_corrections', name: 'ขอแก้เวลา & จัดการอุปกรณ์ (Corrections & Devices)', icon: '📝' },
      { key: 'hellocrenn_corrections_requests', name: '1. ขอแก้เวลาย้อนหลัง (Correction Requests)', icon: '✍️', isSubItem: true },
      { key: 'hellocrenn_corrections_devices', name: '2. ผูกอุปกรณ์ (Device Binding)', icon: '📱', isSubItem: true },
      { key: 'hellocrenn_corrections_audit', name: '3. Audit Log (ประวัติตรวจสอบ)', icon: '📜', isSubItem: true },
      { key: 'hellocrenn_shifts', name: 'ตั้งค่ากะงาน & โอที (Shift & OT Settings)', icon: '📅' },
      { key: 'hellocrenn_shifts_templates', name: '1. ตารางเวลากะงาน (Shift Templates)', icon: '⏰', isSubItem: true },
      { key: 'hellocrenn_shifts_employees', name: '2. ผูกกะงานพนักงาน & Selfie/Device', icon: '👥', isSubItem: true },
      { key: 'hellocrenn_shifts_holidays', name: '3. ชนิดโอที & วันหยุดพิเศษ (OT & Holidays)', icon: '✨', isSubItem: true },
      { key: 'hellocrenn_settings', name: 'ตั้งค่าพิกัดสาขา (Branch Geofence Settings)', icon: '🛰️' },
    ]
  },
  {
    id: 'leaveportal',
    name: 'GROUP 9: 🗓️ Sub-app: Leave Portal (ระบบบริหารจัดการการลา)',
    items: [
      { key: 'leaveportal', name: 'เปิดใช้งาน Sub-app Leave Portal (Master Switch)', icon: '🗓️' },
      { key: 'leaveDashboard', name: 'Leave Dashboard (ภาพรวมการลาทุกคน)', icon: '📊', isSubItem: true },
      { key: 'personnelLeave', name: 'Personnel Leave (ภาพรวมการลาส่วนตัว)', icon: '👤', isSubItem: true },
      { key: 'leaveHistory', name: 'ประวัติการลาทั้งหมดของทีม (Team Leave History)', icon: '📋', isSubItem: true },
    ]
  },
  {
    id: 'sop',
    name: 'GROUP 10: 📋 Sub-app: SOP (คู่มือมาตรฐานและพัฒนาเมนู)',
    items: [
      { key: 'sop', name: 'เปิดใช้งาน Sub-app SOP (Master Switch)', icon: '📋' },
      { key: 'rndReport', name: 'R&D Report (เทสสูตรและพัฒนาเมนูใหม่)', icon: '🔬', isSubItem: true },
    ]
  },
  {
    id: 'paysnap',
    name: 'GROUP 11: 💰 Sub-app: PaySnap (คำนวณเงินเดือน)',
    items: [
      { key: 'paysnap', name: 'เปิดใช้งาน Sub-app PaySnap (Master Switch)', icon: '💰' },
      { key: 'paysnap_runs', name: '1. คำนวณรอบจ่าย (Draft / Lock / Paid)', icon: '🧮', isSubItem: true },
      { key: 'paysnap_compensation', name: '2. ฐานเงินเดือนพนักงาน (Compensation)', icon: '👥', isSubItem: true },
      { key: 'paysnap_rules', name: '3. กฎการหัก & รอบตัดเงินเดือน (Rules)', icon: '⚙️', isSubItem: true },
    ]
  }
];

// Single source of truth for all permission keys used by "Select All" presets
const ALL_PERMISSION_KEYS: (keyof UserPermissions)[] = PERMISSION_GROUPS.flatMap((group) =>
  group.items.map((item) => item.key)
);

const APP_FUNCTIONS: { id: keyof AppPermissions; name: string }[] = [
  { id: 'dashboardBar', name: 'สรุปภาพรวมสต็อก บาร์ (Dashboard Bar)' },
  { id: 'dashboardBakery', name: 'สรุปภาพรวมสต็อก ครัว (Dashboard Bakery)' },
  { id: 'stockTableBar', name: 'บันทึกสต็อกบาร์ (Stock Table Bar)' },
  { id: 'stockTableBakery', name: 'บันทึกสต็อกครัว (Stock Table Bakery)' },
  { id: 'bakeryPlan', name: 'แผนงาน Bakery (Master Switch)' },
  { id: 'bakeryPlan_production', name: 'แผนงาน Bakery: แผนการผลิต' },
  { id: 'bakeryPlan_sales', name: 'แผนงาน Bakery: แผนการขาย' },
  { id: 'barReceiving', name: 'รายงานตรวจรับวัตถุดิบ บาร์ (Receiving)' },
  { id: 'bakeryReceiving', name: 'รายงานตรวจรับวัตถุดิบ ครัว (Receiving)' },
  { id: 'dailyStockCountBar', name: 'รายงานนับสต็อกบาร์รายวัน' },
  { id: 'dailyStockCountBakery', name: 'รายงานนับสต็อกครัวรายวัน' },
  { id: 'checklistsBar', name: 'เช็คลิสต์เตรียมความพร้อม บาร์' },
  { id: 'checklistsBakery', name: 'เช็คลิสต์เตรียมความพร้อม ครัว' },
  { id: 'purchasingReport', name: 'สรุปยอดสั่งซื้อ (Purchasing)' },
  { id: 'orderedItems', name: 'รายการวัตถุดิบที่สั่งซื้อแล้ว (Ordered Items)' },
  { id: 'historyLogs', name: 'ประวัติการแก้ไขข้อมูล (Audit Logs)' },
  { id: 'historyChecklist', name: 'ประวัติ Check-in & Check-out' },
  { id: 'historyWaste', name: 'รายงาน Waste เมล็ดกาแฟ' },
  { id: 'historyReceiving', name: 'ประวัติการรับวัตถุดิบ' },
  { id: 'manageIngredients', name: 'จัดการรายการวัตถุดิบ' },
  { id: 'adminTools', name: 'ตั้งค่าผู้ดูแลระบบ (Admin Only)' },
  { id: 'prodcalc' as any, name: 'คำนวณต้นทุนการผลิต (ProdCalc)' },
  { id: 'prodcalc_ingredients' as any, name: 'ProdCalc: วัตถุดิบ & Yield' },
  { id: 'prodcalc_recipes' as any, name: 'ProdCalc: สูตรอาหาร / สินค้า' },
  { id: 'prodcalc_reports' as any, name: 'ProdCalc: รายงานต้นทุน' },
  { id: 'hellocrenn' as any, name: 'ลงเวลาเข้า-ออกงาน (Hello, Crenn GPS)' },
  { id: 'hellocrenn_dashboard' as any, name: 'Hello, Crenn: ภาพรวมการลงเวลาพนักงาน (Admin)' },
  { id: 'hellocrenn_scan' as any, name: 'Hello, Crenn: สแกนเวลาตนเอง' },
  { id: 'hellocrenn_history' as any, name: 'Hello, Crenn: ประวัติเข้า-ออกงาน' },
  { id: 'hellocrenn_corrections' as any, name: 'Hello, Crenn: ขอแก้เวลา & จัดการอุปกรณ์' },
  { id: 'hellocrenn_corrections_requests' as any, name: 'Hello, Crenn: 1. ขอแก้เวลาย้อนหลัง' },
  { id: 'hellocrenn_corrections_devices' as any, name: 'Hello, Crenn: 2. ผูกอุปกรณ์ (Device)' },
  { id: 'hellocrenn_corrections_audit' as any, name: 'Hello, Crenn: 3. Audit Log' },
  { id: 'hellocrenn_shifts' as any, name: 'Hello, Crenn: ตั้งค่ากะงาน & โอที' },
  { id: 'hellocrenn_shifts_templates' as any, name: 'Hello, Crenn: 1. ตารางเวลากะงาน' },
  { id: 'hellocrenn_shifts_employees' as any, name: 'Hello, Crenn: 2. ผูกกะงานพนักงาน' },
  { id: 'hellocrenn_shifts_holidays' as any, name: 'Hello, Crenn: 3. ชนิดโอที & วันหยุดพิเศษ' },
  { id: 'hellocrenn_settings' as any, name: 'Hello, Crenn: ตั้งค่าพิกัดสาขา' },
  { id: 'leaveportal' as any, name: 'ระบบบริหารจัดการการลา (Leave Portal)' },
  { id: 'leaveDashboard' as any, name: 'Leave Dashboard (ภาพรวมการลาทุกคน)' },
  { id: 'personnelLeave' as any, name: 'Personnel Leave (ภาพรวมการลาส่วนตัว)' },
  { id: 'leaveHistory' as any, name: 'ประวัติการลาทั้งหมดของทีม (Team Leave History)' },
  { id: 'sop' as any, name: 'Sub-app: SOP (คู่มือมาตรฐานและพัฒนาเมนู)' },
  { id: 'rndReport', name: 'SOP: R&D Report (เทสสูตรและพัฒนาเมนูใหม่)' },
  { id: 'paysnap' as any, name: 'Sub-app: PaySnap (คำนวณเงินเดือน)' },
  { id: 'paysnap_runs' as any, name: 'PaySnap: 1. คำนวณรอบจ่าย (Draft / Lock / Paid)' },
  { id: 'paysnap_compensation' as any, name: 'PaySnap: 2. ฐานเงินเดือนพนักงาน' },
  { id: 'paysnap_rules' as any, name: 'PaySnap: 3. กฎการหัก & รอบตัดเงินเดือน' }
];

const DEFAULT_PERMISSIONS: AppPermissions = {
  dashboardBar: 'Edit',
  dashboardBakery: 'Edit',
  stockTableBar: 'Edit',
  stockTableBakery: 'Edit',
  bakeryPlan: 'Edit',
  bakeryPlan_production: 'Edit',
  bakeryPlan_sales: 'Edit',
  barReceiving: 'Edit',
  bakeryReceiving: 'Edit',
  dailyStockCountBar: 'Edit',
  dailyStockCountBakery: 'Edit',
  checklistsBar: 'Edit',
  checklistsBakery: 'Edit',
  rndReport: 'Edit',
  purchasingReport: 'Edit',
  orderedItems: 'Edit',
  historyLogs: 'Edit',
  historyChecklist: 'Edit',
  historyWaste: 'Edit',
  historyReceiving: 'Edit',
  manageIngredients: 'Edit',
  adminTools: 'Hidden',
  prodcalc: 'Hidden',
  prodcalc_ingredients: 'Hidden',
  prodcalc_recipes: 'Hidden',
  prodcalc_reports: 'Hidden',
  hellocrenn: 'Edit',
  hellocrenn_dashboard: 'Hidden',
  hellocrenn_scan: 'Edit',
  hellocrenn_history: 'Review',
  hellocrenn_corrections: 'Edit',
  hellocrenn_corrections_requests: 'Edit',
  hellocrenn_corrections_devices: 'Edit',
  hellocrenn_corrections_audit: 'Review',
  hellocrenn_shifts: 'Hidden',
  hellocrenn_shifts_templates: 'Hidden',
  hellocrenn_shifts_employees: 'Hidden',
  hellocrenn_shifts_holidays: 'Hidden',
  hellocrenn_settings: 'Hidden',
  leaveportal: 'Edit',
  leaveDashboard: 'Review',
  personnelLeave: 'Edit',
  leaveHistory: 'Review',
  sop: 'Edit',
  paysnap: 'Hidden',
  paysnap_runs: 'Hidden',
  paysnap_compensation: 'Hidden',
  paysnap_rules: 'Hidden'
};

// Helper for sorting users by official position hierarchy
function getRoleRank(role: string): number {
  const r = (role || '').toUpperCase().trim();
  if (r === 'CO-FOUNDER' || r === 'COFOUNDER') return 1;
  if (r === 'OWNER') return 2;
  if (r === 'ADMIN') return 3;
  if (r === 'BRANCH MANAGER' || r === 'BRANCHMANAGER') return 4;
  if (r === 'HEAD BAKER') return 5;
  if (r === 'SENIOR BAKER') return 6;
  if (r === 'JUNIOR BAKER' || r === 'BAKER') return 7;
  if (r === 'BARISTA') return 8;
  if (r === 'BARISTA ASSISTANCE' || r === 'BARISTA ASSISTANT') return 9;
  if (r === 'CASHIER') return 10;
  if (r === 'SERVER/RUNNER' || r === 'SERVER' || r === 'RUNNER') return 11;
  if (r === 'DISHWASHER/CLEANER' || r === 'CLEANER' || r === 'DISHWASHER') return 12;
  return 99;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

const THAI_MONTHS_FULL = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

const MAX_DAYS_BY_MONTH: Record<number, number> = {
  1: 31, 2: 29, 3: 31, 4: 30, 5: 31, 6: 30,
  7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31,
};

const EMPLOYMENT_STATUS_OPTIONS: EmploymentStatus[] = ['Full Time', 'Part Time', 'Probation'];

const USER_PROFILE_META_STORAGE_KEY = 'crenn_user_profile_meta_map';

interface UserProfileMetaEntry {
  employmentStatus?: EmploymentStatus | '';
  startDate?: string;
  birthDate?: string;
}

function normalizeEmploymentStatus(val?: string | null): EmploymentStatus | '' {
  if (!val || typeof val !== 'string') return '';
  const cleaned = val.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (cleaned === 'full time' || cleaned === 'fulltime') return 'Full Time';
  if (cleaned === 'part time' || cleaned === 'parttime') return 'Part Time';
  if (cleaned === 'probation') return 'Probation';
  return '';
}

function normalizeStartDate(val?: string | null): string {
  if (!val || typeof val !== 'string') return '';
  const trimmed = val.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

function formatStartDateDisplay(yyyyMmDd?: string | null): string {
  const clean = normalizeStartDate(yyyyMmDd);
  if (!clean) return '';
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return clean;
  const dt = new Date(y, m - 1, d);
  if (Number.isNaN(dt.getTime())) return clean;
  return dt.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function calcTenureSummary(yyyyMmDd?: string | null): string {
  const clean = normalizeStartDate(yyyyMmDd);
  if (!clean) return '';
  const [y, m, d] = clean.split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (Number.isNaN(start.getTime())) return '';
  if (start > today) return 'ยังไม่ถึงวันเริ่มงาน';

  let months = (today.getFullYear() - start.getFullYear()) * 12 + (today.getMonth() - start.getMonth());
  let days = today.getDate() - start.getDate();
  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(today.getFullYear(), today.getMonth(), 0).getDate();
    days += prevMonthLastDay;
  }
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ปี`);
  if (remMonths > 0) parts.push(`${remMonths} เดือน`);
  if (days > 0 || parts.length === 0) parts.push(`${days} วัน`);
  return `อายุงาน ${parts.join(' ')}`;
}

function readLocalProfileMetaMap(): Record<string, UserProfileMetaEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(USER_PROFILE_META_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalProfileMetaMap(map: Record<string, UserProfileMetaEntry>) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(USER_PROFILE_META_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function renderEmploymentStatusBadge(status?: string | null) {
  const normalized = normalizeEmploymentStatus(status);
  if (!normalized) return null;
  const baseClass =
    'whitespace-nowrap inline-flex items-center justify-center font-bold px-1.5 py-0.5 rounded-[5px] text-[9.5px] md:text-[10.5px] leading-tight border';
  if (normalized === 'Full Time') {
    return <span className={`bg-[#E8F3F2] text-[#2D4A49] border-[#B8D4D2] ${baseClass}`}>Full Time</span>;
  }
  if (normalized === 'Part Time') {
    return <span className={`bg-sky-50 text-sky-700 border-sky-200 ${baseClass}`}>Part Time</span>;
  }
  return <span className={`bg-amber-50 text-amber-700 border-amber-200 ${baseClass}`}>Probation</span>;
}

function BirthDayMonthPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: string;
  onChange: (mmDd: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const parsed = parseBirthMonthDay(value);
  const [dayVal, setDayVal] = useState<string>(parsed ? String(parsed.day).padStart(2, '0') : '');
  const [monthVal, setMonthVal] = useState<string>(parsed ? String(parsed.month).padStart(2, '0') : '');

  useEffect(() => {
    const p = parseBirthMonthDay(value);
    setDayVal(p ? String(p.day).padStart(2, '0') : '');
    setMonthVal(p ? String(p.month).padStart(2, '0') : '');
  }, [value]);

  const maxDay = monthVal ? (MAX_DAYS_BY_MONTH[Number(monthVal)] || 31) : 31;

  const handleDayChange = (nextDay: string) => {
    setDayVal(nextDay);
    if (!nextDay) {
      if (value) onChange('');
      return;
    }
    if (monthVal) {
      onChange(`${monthVal}-${nextDay}`);
    }
  };

  const handleMonthChange = (nextMonth: string) => {
    setMonthVal(nextMonth);
    if (!nextMonth) {
      if (value) onChange('');
      return;
    }
    const maxForMonth = MAX_DAYS_BY_MONTH[Number(nextMonth)] || 31;
    let adjustedDay = dayVal;
    if (adjustedDay && Number(adjustedDay) > maxForMonth) {
      adjustedDay = String(maxForMonth).padStart(2, '0');
      setDayVal(adjustedDay);
    }
    if (adjustedDay) {
      onChange(`${nextMonth}-${adjustedDay}`);
    }
  };

  if (compact) {
    return (
      <div
        className="inline-flex items-center gap-0.5 bg-[#F8FCFC] border border-[#D4E4E3] rounded px-1 py-0.5 text-[9.5px] md:text-[10.5px] text-[#2D4A49]"
        title="ระบุวันเกิด (วันที่และเดือน) เพื่อคำนวณวันลาพักประจำวันเกิดทุกปี"
      >
        <span className="text-[9.5px] md:text-[10.5px]">🎂</span>
        <select
          value={dayVal}
          disabled={disabled}
          onChange={(e) => handleDayChange(e.target.value)}
          className="bg-transparent text-[9.5px] md:text-[10.5px] font-semibold text-[#2D4A49] outline-none cursor-pointer disabled:cursor-not-allowed tabular-nums"
          aria-label="วันที่เกิด"
        >
          <option value="">วัน</option>
          {Array.from({ length: maxDay }, (_, i) => String(i + 1).padStart(2, '0')).map((d) => (
            <option key={d} value={d}>
              {Number(d)}
            </option>
          ))}
        </select>
        <span className="text-[#9AB5B3]">/</span>
        <select
          value={monthVal}
          disabled={disabled}
          onChange={(e) => handleMonthChange(e.target.value)}
          className="bg-transparent text-[9.5px] md:text-[10.5px] font-semibold text-[#2D4A49] outline-none cursor-pointer disabled:cursor-not-allowed"
          aria-label="เดือนเกิด"
        >
          <option value="">เดือน</option>
          {THAI_MONTHS_SHORT.map((mLabel, idx) => {
            const mCode = String(idx + 1).padStart(2, '0');
            return (
              <option key={mCode} value={mCode}>
                {mLabel}
              </option>
            );
          })}
        </select>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <select
        value={dayVal}
        disabled={disabled}
        onChange={(e) => handleDayChange(e.target.value)}
        className="w-28 h-[38px] md:h-[32px] px-2.5 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/20 focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white transition-all font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed tabular-nums"
        aria-label="วันที่เกิด"
      >
        <option value="">-- วันที่ --</option>
        {Array.from({ length: maxDay }, (_, i) => String(i + 1).padStart(2, '0')).map((d) => (
          <option key={d} value={d}>
            วันที่ {Number(d)}
          </option>
        ))}
      </select>
      <select
        value={monthVal}
        disabled={disabled}
        onChange={(e) => handleMonthChange(e.target.value)}
        className="flex-1 min-w-[120px] h-[38px] md:h-[32px] px-2.5 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/20 focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white transition-all font-medium cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        aria-label="เดือนเกิด"
      >
        <option value="">-- เดือน --</option>
        {THAI_MONTHS_FULL.map((mLabel, idx) => {
          const mCode = String(idx + 1).padStart(2, '0');
          return (
            <option key={mCode} value={mCode}>
              {mLabel}
            </option>
          );
        })}
      </select>
    </div>
  );
}

interface UserSettingsProps {
  branch?: string;
  currentUser?: { name: string; role: UserRole | string; permissions?: AppPermissions | any; branch?: string };
  user?: { name: string; role: UserRole | string; permissions?: AppPermissions | any; branch?: string };
  isReadOnly?: boolean;
  onCurrentUserUpdated?: (user: { name: string; role: UserRole; permissions?: AppPermissions }) => void;
  onRoleTemplatesUpdated?: (templates: Record<string, UserPermissions>) => void;
  onNavigate?: (tab: any) => void;
}

export function UserSettings(props: UserSettingsProps) {
  const isAuthorized = (): boolean => {
    const u = props.currentUser || props.user;
    if (!u) return false;
    return canViewPage(u, 'userSettings');
  };

  if (!isAuthorized()) {
    return (
      <div className="py-12 px-6 text-center bg-[#F0F5F4] min-h-[60vh] flex flex-col items-center justify-center rounded-2xl border border-[#D4E4E3]">
        <div className="w-14 h-14 rounded-full bg-rose-100 flex items-center justify-center mb-4 text-2xl">
          🔒
        </div>
        <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-2">
          ไม่มีสิทธิ์เข้าถึงหน้านี้
        </h2>
        <p className="text-[10px] md:text-[11px] text-[#6B8F8E] max-w-sm leading-relaxed mb-6">
          หน้านี้สำหรับผู้ดูแลระบบเท่านั้น
          กรุณาติดต่อ Admin หรือ Co-founder
          หากต้องการเข้าถึง
        </p>
        <button
          type="button"
          onClick={() => props.onNavigate?.('home')}
          className="min-h-[44px] md:min-h-0 md:h-[32px] bg-[#2D4A49] hover:bg-[#203635] text-white rounded-[8px] px-5 text-[12px] md:text-[11px] font-semibold cursor-pointer transition-colors"
        >
          กลับหน้าหลัก
        </button>
      </div>
    );
  }

  return <UserSettingsContent {...props} />;
}

function UserSettingsContent({ currentUser, onCurrentUserUpdated, onRoleTemplatesUpdated, branch, onNavigate, user, isReadOnly }: UserSettingsProps) {
  const initialBranch = branch || user?.branch || currentUser?.branch || 'Rayong';
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>(initialBranch);

  useEffect(() => {
    const active = branch || user?.branch || currentUser?.branch;
    if (active) {
      setSelectedBranchFilter(active);
    }
  }, [branch, user?.branch, currentUser?.branch]);

  const [users, setUsers] = useState<AppUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [activeModalTab, setActiveModalTab] = useState<'general' | 'permissions' | 'leaveQuota'>('general');
  const [isChangingPassword, setIsChangingPassword] = useState<string | null>(null);
  const [revealedPasswordIds, setRevealedPasswordIds] = useState<Record<string, boolean>>({});
  const [copiedPasswordUserId, setCopiedPasswordUserId] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<{id: string, name: string} | null>(null);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);

  // User save status & dirty tracking (matches DailyBakeryRecord)
  const [isSavingUser, setIsSavingUser] = useState(false);
  const [justSavedUser, setJustSavedUser] = useState(false);
  const [isUserFormDirty, setIsUserFormDirty] = useState(false);
  const [userSaveStatus, setUserSaveStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  
  const [formData, setFormData] = useState<{
    name: string;
    role: UserRole;
    branch: Branch;
    password: string;
    avatar: string;
    birthDate: string;
    employmentStatus: EmploymentStatus | '';
    startDate: string;
    permissions: UserPermissions;
  }>({
    name: '',
    role: 'Barista' as UserRole,
    branch: (initialBranch === 'Bangkok' ? 'Bangkok' : 'Rayong') as Branch,
    password: '',
    avatar: '',
    birthDate: '',
    employmentStatus: '',
    startDate: '',
    permissions: applyRoleDefaults('Barista')
  });
  
  const [passwordForm, setPasswordForm] = useState({
    password: ''
  });

  const [roleTemplates, setRoleTemplates] = useState<Record<string, UserPermissions>>({});
  const [availableBranchTemplates, setAvailableBranchTemplates] = useState<{ branch: string; data: Record<string, UserPermissions> }[]>([]);
  const [syncAcrossAllBranches, setSyncAcrossAllBranches] = useState(true);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [selectedTemplateRole, setSelectedTemplateRole] = useState<string>('Barista');
  const [templateForm, setTemplateForm] = useState<UserPermissions>(() => applyRoleDefaults('Barista'));
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  // Annual Leave Quotas Settings State (Per Year & Per Employee)
  const currentCalendarYear = String(new Date().getFullYear());
  const loggedInBranch = branch || user?.branch || currentUser?.branch || 'Rayong';
  const [annualLeaveQuotas, setAnnualLeaveQuotas] = useState<AnnualLeaveQuotasByYear>({});
  const [isLeaveQuotaModalOpen, setIsLeaveQuotaModalOpen] = useState(false);
  const [leaveQuotaYear, setLeaveQuotaYear] = useState<string>(currentCalendarYear);
  const [leaveQuotaBranchFilter, setLeaveQuotaBranchFilter] = useState<string>(loggedInBranch);
  const [leaveQuotaSearch, setLeaveQuotaSearch] = useState<string>('');
  const [leaveQuotaDraft, setLeaveQuotaDraft] = useState<AnnualLeaveQuotasByYear>({});
  const [allUsersForQuotas, setAllUsersForQuotas] = useState<AppUser[]>([]);
  const [isSavingLeaveQuotas, setIsSavingLeaveQuotas] = useState(false);
  const [justSavedLeaveQuotas, setJustSavedLeaveQuotas] = useState(false);
  const [leaveQuotaSaveStatus, setLeaveQuotaSaveStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [userQuotaYear, setUserQuotaYear] = useState<string>(currentCalendarYear);
  const [userQuotaDraft, setUserQuotaDraft] = useState<Record<string, EmployeeAnnualLeaveQuota>>({});
  const [isUserQuotaDirty, setIsUserQuotaDirty] = useState(false);

  // Dynamic custom roles & Role action modal state (Create / Rename)
  const [customRoles, setCustomRoles] = useState<string[]>([]);
  const [roleActionModal, setRoleActionModal] = useState<{ mode: 'create' | 'rename' | null; initialName: string }>({ mode: null, initialName: '' });
  const [roleInputText, setRoleInputText] = useState('');

  // Standard 4-state Save controllers for Role Template & Role Action modals
  const templateSave = useSaveState({ enableUnloadGuard: false });
  const roleActionSave = useSaveState({ enableUnloadGuard: false });
  const modalCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (modalCloseTimerRef.current !== null) {
        window.clearTimeout(modalCloseTimerRef.current);
      }
    };
  }, []);

  const scheduleModalClose = useCallback((closeFn: () => void) => {
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
    }
    modalCloseTimerRef.current = window.setTimeout(() => {
      closeFn();
      modalCloseTimerRef.current = null;
    }, 300);
  }, []);

  const syncUsersToLocalStorage = useCallback((list: AppUser[], filterBranch: string) => {
    if (typeof window === 'undefined') return;
    try {
      const cleanByBranch = (br: Branch) =>
        list.filter((u) => u && normalizeBranchKey(u.branch) === normalizeBranchKey(br));

      if (filterBranch === 'ALL') {
        localStorage.setItem('cafe-app-users-Rayong', JSON.stringify(cleanByBranch('Rayong')));
        localStorage.setItem('cafe-app-users-Bangkok', JSON.stringify(cleanByBranch('Bangkok')));
        localStorage.setItem('cafe-app-users', JSON.stringify(list));
        localStorage.setItem('app_users', JSON.stringify(list));
      } else {
        const targetBr: Branch = normalizeBranchKey(filterBranch) === 'bangkok' ? 'Bangkok' : 'Rayong';
        const branchFiltered = list.filter(
          (u) => u && (!u.branch || normalizeBranchKey(u.branch) === normalizeBranchKey(targetBr))
        ).map((u) => ({ ...u, branch: (u.branch || targetBr) as Branch }));
        localStorage.setItem(`cafe-app-users-${targetBr}`, JSON.stringify(branchFiltered));

        const otherBr: Branch = targetBr === 'Rayong' ? 'Bangkok' : 'Rayong';
        let otherBranchUsers: AppUser[] = [];
        try {
          const otherRaw = localStorage.getItem(`cafe-app-users-${otherBr}`);
          if (otherRaw) {
            const parsedOther = JSON.parse(otherRaw);
            if (Array.isArray(parsedOther)) {
              const movedOrUpdatedIds = new Set(branchFiltered.map((u) => u.id));
              otherBranchUsers = parsedOther.filter(
                (u: any) =>
                  u &&
                  normalizeBranchKey(u.branch) === normalizeBranchKey(otherBr) &&
                  !movedOrUpdatedIds.has(u.id)
              );
            }
          }
        } catch {}
        const combined = [...branchFiltered, ...otherBranchUsers];
        localStorage.setItem('cafe-app-users', JSON.stringify(combined));
        localStorage.setItem('app_users', JSON.stringify(combined));
      }
    } catch (e) {
      console.warn('syncUsersToLocalStorage error:', e);
    }
  }, []);

  // Standard roles list default
  const DEFAULT_ROLES_LIST = useMemo(() => [
    'Admin',
    'Owner',
    'Co-founder',
    'Branch Manager',
    'Head Baker',
    'Senior Baker',
    'Junior Baker',
    'Barista',
    'Barista Assistance',
    'Cashier',
    'Server/Runner',
    'Dishwasher/Cleaner'
  ], []);

  // Configured roles state (allows editing, deleting standard or custom roles)
  const [configuredRoles, setConfiguredRoles] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('crenn_configured_roles');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return DEFAULT_ROLES_LIST;
  });

  // Compute all available dynamic roles across configured roles, templates, custom, and users, sorted alphabetically
  const allAvailableRoles = useMemo(() => {
    const roleSet = new Set<string>();
    configuredRoles.forEach(r => { if (r && r.trim()) roleSet.add(r.trim()); });
    customRoles.forEach(r => { if (r && r.trim()) roleSet.add(r.trim()); });
    Object.keys(roleTemplates).forEach(r => { if (r && r.trim()) roleSet.add(r.trim()); });
    users.forEach(u => { if (u.role && u.role.trim()) roleSet.add(u.role.trim()); });
    return Array.from(roleSet).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [configuredRoles, customRoles, roleTemplates, users]);

  // Handle open modal for creating a new role
  const handleOpenCreateRole = () => {
    setRoleInputText('');
    roleActionSave.setIsDirty(false);
    setRoleActionModal({ mode: 'create', initialName: '' });
  };

  // Handle open modal for renaming current role
  const handleOpenRenameRole = () => {
    setRoleInputText(selectedTemplateRole);
    roleActionSave.setIsDirty(false);
    setRoleActionModal({ mode: 'rename', initialName: selectedTemplateRole });
  };

  // Handle saving role create/rename action
  const handleSaveRoleAction = async () => {
    const newName = roleInputText.trim();
    if (!newName) return;

    if (roleActionModal.mode === 'rename') {
      const oldName = roleActionModal.initialName;
      if (oldName.toLowerCase().trim() === newName.toLowerCase().trim()) {
        setRoleActionModal({ mode: null, initialName: '' });
        return;
      }
    }

    await roleActionSave.runSave(async () => {
      if (roleActionModal.mode === 'create') {
        const alreadyExists = allAvailableRoles.some(r => r.toLowerCase().trim() === newName.toLowerCase().trim());
        const defaultPerms = applyRoleDefaults(newName);
        const updatedTemplates = { ...roleTemplates, [newName]: defaultPerms };
        
        const updatedRoles = Array.from(new Set([...configuredRoles, newName]));
        setConfiguredRoles(updatedRoles);
        try {
          localStorage.setItem('crenn_configured_roles', JSON.stringify(updatedRoles));
        } catch (e) {}

        setCustomRoles(prev => Array.from(new Set([...prev, newName])));
        setRoleTemplates(updatedTemplates);
        onRoleTemplatesUpdated?.(updatedTemplates);
        setSelectedTemplateRole(newName);
        setTemplateForm({ ...defaultPerms });

        // Save to Supabase
        if (supabase) {
          try {
            const activeBr = selectedBranchFilter !== 'ALL' ? selectedBranchFilter : 'Rayong';
            await supabase.from('app_settings').upsert([
              { branch: 'GLOBAL', setting_key: 'role_permissions_templates', setting_value: updatedTemplates },
              { branch: activeBr, setting_key: 'role_permissions_templates', setting_value: updatedTemplates },
              { branch: 'GLOBAL', setting_key: 'configured_roles_list', setting_value: updatedRoles },
              { branch: activeBr, setting_key: 'configured_roles_list', setting_value: updatedRoles }
            ], { onConflict: 'branch,setting_key' });
          } catch (e) {
            console.warn('Supabase create role template error:', e);
          }
        }

        setUserSaveStatus({
          type: 'success',
          message: alreadyExists 
            ? `เลือกตำแหน่ง "${newName}" และโหลดการตั้งค่าสิทธิ์เรียบร้อยแล้ว`
            : `สร้างตำแหน่งใหม่ "${newName}" และกำหนดสิทธิ์เริ่มต้นเรียบร้อยแล้ว`
        });
      } else if (roleActionModal.mode === 'rename') {
        const oldName = roleActionModal.initialName;
        const currentPerms = normalizePermissions(templateForm || roleTemplates[oldName], oldName);
        const updatedTemplates = { ...roleTemplates };
        delete updatedTemplates[oldName];
        updatedTemplates[newName] = currentPerms;

        const updatedRoles = configuredRoles.map(r => r === oldName ? newName : r);
        if (!updatedRoles.includes(newName)) updatedRoles.push(newName);
        setConfiguredRoles(updatedRoles);
        try {
          localStorage.setItem('crenn_configured_roles', JSON.stringify(updatedRoles));
        } catch (e) {}

        setRoleTemplates(updatedTemplates);
        onRoleTemplatesUpdated?.(updatedTemplates);
        setSelectedTemplateRole(newName);
        setCustomRoles(prev => prev.map(r => r === oldName ? newName : r));

        // Rename role for matching users in local state and Supabase app_users
        const updatedUsersList = users.map(u => {
          if ((u.role || '').toLowerCase().trim() === oldName.toLowerCase().trim()) {
            return { ...u, role: newName };
          }
          return u;
        });
        setUsers(updatedUsersList);

        if (supabase) {
          try {
            const activeBr = selectedBranchFilter !== 'ALL' ? selectedBranchFilter : 'Rayong';
            await supabase.from('app_settings').upsert([
              { branch: 'GLOBAL', setting_key: 'role_permissions_templates', setting_value: updatedTemplates },
              { branch: activeBr, setting_key: 'role_permissions_templates', setting_value: updatedTemplates },
              { branch: 'GLOBAL', setting_key: 'configured_roles_list', setting_value: updatedRoles },
              { branch: activeBr, setting_key: 'configured_roles_list', setting_value: updatedRoles }
            ], { onConflict: 'branch,setting_key' });

            // Update app_users table roles
            const { data: dbUsers } = await supabase.from('app_users').select('id, role');
            if (dbUsers) {
              const matchingUsers = dbUsers.filter(u => (u.role || '').toLowerCase().trim() === oldName.toLowerCase().trim());
              for (const tu of matchingUsers) {
                await supabase.from('app_users').update({ role: newName }).eq('id', tu.id);
              }
            }
          } catch (e) {
            console.warn('Supabase rename role error:', e);
          }
        }

        setUserSaveStatus({
          type: 'success',
          message: `เปลี่ยนชื่อตำแหน่งจาก "${oldName}" เป็น "${newName}" เรียบร้อยแล้ว`
        });
      }
    });

    scheduleModalClose(() => {
      setRoleActionModal({ mode: null, initialName: '' });
    });
  };

  // Handle deleting current selected role template
  const handleDeleteTemplateRole = async () => {
    const roleToDelete = selectedTemplateRole;
    if (!roleToDelete) return;

    const confirmDelete = window.confirm(`คุณต้องการลบตำแหน่ง "${roleToDelete}" ออกจากรายการ Role Template ใช่หรือไม่?`);
    if (!confirmDelete) return;

    const updatedTemplates = { ...roleTemplates };
    delete updatedTemplates[roleToDelete];

    const updatedRoles = configuredRoles.filter(r => r !== roleToDelete);
    setConfiguredRoles(updatedRoles);
    try {
      localStorage.setItem('crenn_configured_roles', JSON.stringify(updatedRoles));
    } catch (e) {}

    setRoleTemplates(updatedTemplates);
    onRoleTemplatesUpdated?.(updatedTemplates);
    setCustomRoles(prev => prev.filter(r => r !== roleToDelete));

    const remainingRoles = updatedRoles.filter(r => r !== roleToDelete).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    const nextRole = remainingRoles.length > 0 ? remainingRoles[0] : 'Barista';
    setSelectedTemplateRole(nextRole);
    setTemplateForm(normalizePermissions(updatedTemplates[nextRole], nextRole));

    if (supabase) {
      try {
        const activeBr = selectedBranchFilter !== 'ALL' ? selectedBranchFilter : 'Rayong';
        await supabase.from('app_settings').upsert([
          { branch: 'GLOBAL', setting_key: 'role_permissions_templates', setting_value: updatedTemplates },
          { branch: activeBr, setting_key: 'role_permissions_templates', setting_value: updatedTemplates },
          { branch: 'GLOBAL', setting_key: 'configured_roles_list', setting_value: updatedRoles },
          { branch: activeBr, setting_key: 'configured_roles_list', setting_value: updatedRoles }
        ], { onConflict: 'branch,setting_key' });
      } catch (e) {
        console.warn('Supabase delete role template error:', e);
      }
    }

    setUserSaveStatus({
      type: 'success',
      message: `ลบตำแหน่ง "${roleToDelete}" ออกจากรายการเรียบร้อยแล้ว`
    });
  };

  const getRoleDefaults = useCallback((role: string): UserPermissions => {
    if (roleTemplates[role]) {
      return roleTemplates[role];
    }
    const foundKey = Object.keys(roleTemplates).find(k => k.toLowerCase() === (role || '').toLowerCase());
    if (foundKey && roleTemplates[foundKey]) {
      return roleTemplates[foundKey];
    }
    return applyRoleDefaults(role);
  }, [roleTemplates]);

  // ━━━━ QUICK PRESET HANDLERS ━━━━
  const handlePresetAll = (level: PagePermission) => {
    setIsUserFormDirty(true);
    const updated: any = { ...formData.permissions };
    ALL_PERMISSION_KEYS.forEach(k => {
      updated[k] = level;
    });
    setFormData(prev => ({ ...prev, permissions: updated }));
  };

  const handlePresetBarFull = () => {
    setIsUserFormDirty(true);
    const barKeys: (keyof UserPermissions)[] = ['bar_stock', 'bar_receiving', 'bar_stockcount', 'bar_waste', 'bar_checkin', 'bar_coffeeWaste'];
    const updated: any = { ...formData.permissions };
    barKeys.forEach(k => { updated[k] = 'edit'; });
    setFormData(prev => ({ ...prev, permissions: updated }));
  };

  const handlePresetKitchenFull = () => {
    setIsUserFormDirty(true);
    const kitchenKeys: (keyof UserPermissions)[] = ['kitchen_stock', 'kitchen_receiving', 'kitchen_stockcount', 'kitchen_waste', 'kitchen_checkin', 'bakeryPlan', 'dailyBakery'];
    const updated: any = { ...formData.permissions };
    kitchenKeys.forEach(k => { updated[k] = 'edit'; });
    setFormData(prev => ({ ...prev, permissions: updated }));
  };

  const handlePresetBarOnly = () => {
    setIsUserFormDirty(true);
    const barKeys: (keyof UserPermissions)[] = ['bar_stock', 'bar_receiving', 'bar_stockcount', 'bar_waste', 'bar_checkin', 'bar_coffeeWaste'];
    const kitchenKeys: (keyof UserPermissions)[] = ['kitchen_stock', 'kitchen_receiving', 'kitchen_stockcount', 'kitchen_waste', 'kitchen_checkin', 'bakeryPlan', 'dailyBakery'];
    const updated: any = { ...formData.permissions };
    barKeys.forEach(k => { updated[k] = 'edit'; });
    kitchenKeys.forEach(k => { updated[k] = 'hidden'; });
    setFormData(prev => ({ ...prev, permissions: updated }));
  };

  const handlePresetKitchenOnly = () => {
    setIsUserFormDirty(true);
    const barKeys: (keyof UserPermissions)[] = ['bar_stock', 'bar_receiving', 'bar_stockcount', 'bar_waste', 'bar_checkin', 'bar_coffeeWaste'];
    const kitchenKeys: (keyof UserPermissions)[] = ['kitchen_stock', 'kitchen_receiving', 'kitchen_stockcount', 'kitchen_waste', 'kitchen_checkin', 'bakeryPlan', 'dailyBakery'];
    const updated: any = { ...formData.permissions };
    kitchenKeys.forEach(k => { updated[k] = 'edit'; });
    barKeys.forEach(k => { updated[k] = 'hidden'; });
    setFormData(prev => ({ ...prev, permissions: updated }));
  };

  const handlePresetReset = () => {
    setIsUserFormDirty(true);
    const roleDefaults = getRoleDefaults(formData.role);
    setFormData(prev => ({ ...prev, permissions: roleDefaults }));
  };

  // ━━━━ QUICK PRESET HANDLERS FOR ROLE TEMPLATE MODAL ━━━━
  const handleTemplatePresetAll = (level: PagePermission) => {
    templateSave.markDirty();
    const updated: any = { ...templateForm };
    ALL_PERMISSION_KEYS.forEach(k => { updated[k] = level; });
    setTemplateForm(updated);
  };

  const handleTemplatePresetBarFull = () => {
    templateSave.markDirty();
    const barKeys: (keyof UserPermissions)[] = ['bar_stock', 'bar_receiving', 'bar_stockcount', 'bar_waste', 'bar_checkin', 'bar_coffeeWaste'];
    const updated: any = { ...templateForm };
    barKeys.forEach(k => { updated[k] = 'edit'; });
    setTemplateForm(updated);
  };

  const handleTemplatePresetKitchenFull = () => {
    templateSave.markDirty();
    const kitchenKeys: (keyof UserPermissions)[] = ['kitchen_stock', 'kitchen_receiving', 'kitchen_stockcount', 'kitchen_waste', 'kitchen_checkin', 'bakeryPlan', 'dailyBakery'];
    const updated: any = { ...templateForm };
    kitchenKeys.forEach(k => { updated[k] = 'edit'; });
    setTemplateForm(updated);
  };

  const handleTemplatePresetBarOnly = () => {
    templateSave.markDirty();
    const barKeys: (keyof UserPermissions)[] = ['bar_stock', 'bar_receiving', 'bar_stockcount', 'bar_waste', 'bar_checkin', 'bar_coffeeWaste'];
    const kitchenKeys: (keyof UserPermissions)[] = ['kitchen_stock', 'kitchen_receiving', 'kitchen_stockcount', 'kitchen_waste', 'kitchen_checkin', 'bakeryPlan', 'dailyBakery'];
    const updated: any = { ...templateForm };
    barKeys.forEach(k => { updated[k] = 'edit'; });
    kitchenKeys.forEach(k => { updated[k] = 'hidden'; });
    setTemplateForm(updated);
  };

  const handleTemplatePresetKitchenOnly = () => {
    templateSave.markDirty();
    const barKeys: (keyof UserPermissions)[] = ['bar_stock', 'bar_receiving', 'bar_stockcount', 'bar_waste', 'bar_checkin', 'bar_coffeeWaste'];
    const kitchenKeys: (keyof UserPermissions)[] = ['kitchen_stock', 'kitchen_receiving', 'kitchen_stockcount', 'kitchen_waste', 'kitchen_checkin', 'bakeryPlan', 'dailyBakery'];
    const updated: any = { ...templateForm };
    kitchenKeys.forEach(k => { updated[k] = 'edit'; });
    barKeys.forEach(k => { updated[k] = 'hidden'; });
    setTemplateForm(updated);
  };

  // Fetch role templates with comprehensive cross-branch support
  const fetchRoleTemplates = async () => {
    let resolvedTemplates: Record<string, UserPermissions> | null = null;
    const branchesFound: { branch: string; data: Record<string, UserPermissions> }[] = [];

    if (supabase) {
      try {
        // Fetch all role_permissions_templates rows across all branches
        const { data, error } = await supabase
          .from('app_settings')
          .select('*')
          .eq('setting_key', 'role_permissions_templates');

        if (!error && data && data.length > 0) {
          data.forEach((row: any) => {
            if (row.setting_value && typeof row.setting_value === 'object') {
              branchesFound.push({
                branch: row.branch || 'Rayong',
                data: row.setting_value
              });
            }
          });

          // Priority 1: Current selected branch filter
          const targetBranch = selectedBranchFilter !== 'ALL' ? selectedBranchFilter : (branch || 'Rayong');
          if (targetBranch) {
            const currentMatch = data.find((r: any) => r.branch === targetBranch && r.setting_value);
            if (currentMatch && typeof currentMatch.setting_value === 'object') {
              resolvedTemplates = currentMatch.setting_value;
            }
          }

          // Priority 2: GLOBAL branch
          if (!resolvedTemplates) {
            const globalMatch = data.find((r: any) => (r.branch === 'GLOBAL' || r.branch === 'Global') && r.setting_value);
            if (globalMatch && typeof globalMatch.setting_value === 'object') {
              resolvedTemplates = globalMatch.setting_value;
            }
          }

          // Priority 3: Any branch with valid template data
          if (!resolvedTemplates) {
            const anyMatch = data.find((r: any) => r.setting_value && Object.keys(r.setting_value).length > 0);
            if (anyMatch && typeof anyMatch.setting_value === 'object') {
              resolvedTemplates = anyMatch.setting_value;
            }
          }
        }

        // Fetch configured_roles_list if saved in Supabase
        const { data: rolesConfigData } = await supabase
          .from('app_settings')
          .select('setting_value')
          .eq('setting_key', 'configured_roles_list')
          .limit(1);

        if (rolesConfigData && rolesConfigData.length > 0 && Array.isArray(rolesConfigData[0].setting_value)) {
          const list = rolesConfigData[0].setting_value;
          if (list.length > 0) {
            setConfiguredRoles(list);
            try {
              localStorage.setItem('crenn_configured_roles', JSON.stringify(list));
            } catch (e) {}
          }
        }
      } catch (e) {
        console.warn('fetchRoleTemplates error:', e);
      }
    }

    setAvailableBranchTemplates(branchesFound);

    // Fallback to local storage
    if (!resolvedTemplates) {
      const activeBr = selectedBranchFilter !== 'ALL' ? selectedBranchFilter : (branch || 'Rayong');
      const saved = (activeBr ? localStorage.getItem(`role_permissions_templates_${activeBr}`) : null) ||
                    localStorage.getItem('role_permissions_templates') || 
                    localStorage.getItem('role_permissions_templates_global');
      if (saved) {
        try {
          resolvedTemplates = JSON.parse(saved);
        } catch (e) {
          console.warn('LocalStorage read role_permissions_templates error:', e);
        }
      }
    }

    const finalTemplates = normalizeRoleTemplatesMap(resolvedTemplates || {}, true);
    setRoleTemplates(finalTemplates);
    onRoleTemplatesUpdated?.(finalTemplates);

    // If Supabase app_settings didn't have template settings yet, save default templates
    if (supabase && (!resolvedTemplates || Object.keys(resolvedTemplates).length === 0)) {
      try {
        const branches = ['GLOBAL', 'Rayong', 'Bangkok'];
        const upsertPayload = branches.map(b => ({
          branch: b,
          setting_key: 'role_permissions_templates',
          setting_value: finalTemplates
        }));
        await supabase.from('app_settings').upsert(upsertPayload, { onConflict: 'branch,setting_key' });
      } catch (e) {
        console.warn('Auto-seed role_permissions_templates error:', e);
      }
    }
  };

  const effectiveReadOnly = typeof isReadOnly === 'boolean'
    ? isReadOnly
    : isReadOnlyPage(currentUser || user, 'userSettings', roleTemplates);

  // Save role template with cross-branch synchronization and deployment to all matching accounts
  const handleSaveRoleTemplate = async () => {
    if (effectiveReadOnly) return;
    setIsSavingTemplate(true);
    await templateSave.runSave(async () => {
      const newSavePerms = buildSavePermissions(templateForm);
      const updatedTemplates = { ...roleTemplates, [selectedTemplateRole]: templateForm };
      
      const normalizedSelectedRole = (selectedTemplateRole || '').toLowerCase().trim();
      
      // Update local users state for all accounts with matching role
      const updatedUsersList = users.map(u => {
        const uRole = (u.role || '').toLowerCase().trim();
        if (uRole === normalizedSelectedRole) {
          return {
            ...u,
            permissions: newSavePerms
          };
        }
        return u;
      });

      if (supabase) {
        try {
          const branchesToUpdate = new Set<string>(['GLOBAL', 'Rayong', selectedBranchFilter !== 'ALL' ? selectedBranchFilter : 'Rayong']);

          // If sync across all branches is enabled, query all active branches
          if (syncAcrossAllBranches) {
            try {
              const { data: userBranches } = await supabase.from('app_users').select('branch');
              if (userBranches) {
                userBranches.forEach(u => { if (u.branch) branchesToUpdate.add(u.branch); });
              }
              const { data: settingsBranches } = await supabase.from('app_settings').select('branch');
              if (settingsBranches) {
                settingsBranches.forEach(s => { if (s.branch) branchesToUpdate.add(s.branch); });
              }
            } catch (be) {
              console.warn('Could not query all branches list:', be);
            }
          }

          const upsertPayload = Array.from(branchesToUpdate).map(b => ({ 
            branch: b,
            setting_key: 'role_permissions_templates',
            setting_value: updatedTemplates
          }));

          const { error } = await supabase.from('app_settings').upsert(upsertPayload, { onConflict: 'branch,setting_key' });
          if (error) {
            console.warn('Error saving role template to supabase:', error.message);
          }

          // Deploy template permissions directly to all matching user accounts in Supabase app_users table
          try {
            const { data: dbUsers } = await supabase.from('app_users').select('id, role');
            if (dbUsers) {
              const matchingDbUsers = dbUsers.filter(u => (u.role || '').toLowerCase().trim() === normalizedSelectedRole);
              for (const tu of matchingDbUsers) {
                await supabase
                  .from('app_users')
                  .update({ permissions: newSavePerms })
                  .eq('id', tu.id);
              }
            }
          } catch (dbErr) {
            console.warn('Error deploying role template to app_users table:', dbErr);
          }

          // Update cloud permissions map backup in app_settings
          try {
            const activeBr = selectedBranchFilter !== 'ALL' ? selectedBranchFilter : (branch || 'Rayong');
            const { data: existingRows } = await supabase
              .from('app_settings')
              .select('branch, setting_value')
              .eq('setting_key', 'user_permissions_map');

            const branchRow = (existingRows || []).find((r: any) => r.branch === activeBr);
            const currentMap: Record<string, any> = (branchRow?.setting_value && typeof branchRow.setting_value === 'object')
              ? { ...branchRow.setting_value }
              : {};
            updatedUsersList.forEach(u => {
              if ((u.role || '').toLowerCase().trim() === normalizedSelectedRole) {
                currentMap[u.id] = newSavePerms;
                currentMap[u.name] = newSavePerms;
              }
            });

            await supabase
              .from('app_settings')
              .upsert({
                branch: activeBr,
                setting_key: 'user_permissions_map',
                setting_value: currentMap
              }, { onConflict: 'branch,setting_key' });
          } catch (mapErr) {
            console.warn('Cloud user_permissions_map update error:', mapErr);
          }
        } catch (err: any) {
          console.warn('Supabase role template error:', err);
        }
      }
      
      // Save to local storage backups for all matching users
      updatedUsersList.forEach(u => {
        if ((u.role || '').toLowerCase().trim() === normalizedSelectedRole) {
          try {
            localStorage.setItem(`cafe_user_permissions_${u.id}`, JSON.stringify(newSavePerms));
            localStorage.setItem(`cafe_user_permissions_${u.name}`, JSON.stringify(newSavePerms));
          } catch (e) {
            console.warn(e);
          }
        }
      });

      localStorage.setItem('role_permissions_templates', JSON.stringify(updatedTemplates));
      localStorage.setItem('role_permissions_templates_global', JSON.stringify(updatedTemplates));
      if (selectedBranchFilter !== 'ALL') {
        localStorage.setItem(`role_permissions_templates_${selectedBranchFilter}`, JSON.stringify(updatedTemplates));
      }

      setUsers(updatedUsersList);
      syncUsersToLocalStorage(updatedUsersList, selectedBranchFilter);

      // Update current active user if role matches
      if (currentUser && (currentUser.role || '').toLowerCase().trim() === normalizedSelectedRole && onCurrentUserUpdated) {
        onCurrentUserUpdated({
          name: currentUser.name,
          role: currentUser.role as UserRole,
          permissions: newSavePerms as any
        });
      }

      setRoleTemplates(updatedTemplates);
      onRoleTemplatesUpdated?.(updatedTemplates);

      const affectedCount = updatedUsersList.filter(u => (u.role || '').toLowerCase().trim() === normalizedSelectedRole).length;
      setUserSaveStatus({
        type: 'success',
        message: `บันทึก Default Authority สำหรับตำแหน่ง "${selectedTemplateRole}" และอัปเดตสิทธิ์ไปยังบัญชีผู้ใช้อย่างถูกต้องครบถ้วนแล้ว (${affectedCount} บัญชี)`
      });
    });

    setIsSavingTemplate(false);
    scheduleModalClose(() => {
      setIsTemplateModalOpen(false);
    });
  };

  const fetchUsers = async () => {
    setIsLoading(true);
    const activeBranch = selectedBranchFilter;

    // Get locally saved backup for active branch
    let localSavedUsers: AppUser[] = [];
    try {
      const savedBranch = activeBranch !== 'ALL' ? localStorage.getItem(`cafe-app-users-${activeBranch}`) : null;
      const savedGlobal = localStorage.getItem('cafe-app-users');
      if (savedBranch) {
        const parsedBranch = JSON.parse(savedBranch);
        if (Array.isArray(parsedBranch)) {
          localSavedUsers = parsedBranch.filter(
            (u: any) => u && (!u.branch || normalizeBranchKey(u.branch) === normalizeBranchKey(activeBranch))
          );
        }
      } else if (savedGlobal) {
        const parsed = JSON.parse(savedGlobal);
        if (Array.isArray(parsed)) {
          localSavedUsers = activeBranch === 'ALL' 
            ? parsed 
            : parsed.filter((u: any) => u && normalizeBranchKey(u.branch) === normalizeBranchKey(activeBranch));
        }
      }
    } catch (e) {
      console.warn(e);
    }

    const localProfileMetaMap = readLocalProfileMetaMap();
    const hydrateLocalUserMeta = (u: AppUser): AppUser => {
      const meta = localProfileMetaMap[u.id] || localProfileMetaMap[u.name] || {};
      const resolvedStatus = normalizeEmploymentStatus(
        u.employment_status || u.employmentStatus || meta.employmentStatus
      );
      const resolvedStart = normalizeStartDate(
        u.start_date || u.startDate || meta.startDate
      );
      const resolvedBirth = u.birth_date || u.birthDate || meta.birthDate || '';
      return {
        ...u,
        ...(resolvedStatus ? { employmentStatus: resolvedStatus, employment_status: resolvedStatus } : {}),
        ...(resolvedStart ? { startDate: resolvedStart, start_date: resolvedStart } : {}),
        ...(resolvedBirth ? { birthDate: resolvedBirth, birth_date: resolvedBirth } : {}),
      };
    };

    if (supabase) {
      try {
        let query = supabase.from('app_users').select('*');
        if (activeBranch && activeBranch !== 'ALL') {
          query = query.eq('branch', activeBranch);
        }
        const { data, error } = await query;

        // Fetch cloud backups from app_settings if available (permissions map + profile meta map)
        let cloudPermissionsMap: Record<string, any> = {};
        let cloudProfileMetaMap: Record<string, UserProfileMetaEntry> = {};
        try {
          const { data: settingsRows } = await supabase
            .from('app_settings')
            .select('branch, setting_key, setting_value')
            .in('setting_key', ['user_permissions_map', 'user_profile_meta_map']);
          if (settingsRows && settingsRows.length > 0) {
            const permRows = settingsRows.filter((r: any) => r.setting_key === 'user_permissions_map');
            permRows.forEach((r: any) => {
              if (r.setting_value && typeof r.setting_value === 'object') {
                Object.assign(cloudPermissionsMap, r.setting_value);
              }
            });
            if (activeBranch && activeBranch !== 'ALL') {
              const branchRow = permRows.find((r: any) => r.branch === activeBranch);
              if (branchRow?.setting_value && typeof branchRow.setting_value === 'object') {
                Object.assign(cloudPermissionsMap, branchRow.setting_value);
              }
            }

            const metaRows = settingsRows.filter((r: any) => r.setting_key === 'user_profile_meta_map');
            metaRows.forEach((r: any) => {
              if (r.setting_value && typeof r.setting_value === 'object') {
                Object.assign(cloudProfileMetaMap, r.setting_value);
              }
            });
            if (activeBranch && activeBranch !== 'ALL') {
              const branchMetaRow = metaRows.find((r: any) => r.branch === activeBranch);
              if (branchMetaRow?.setting_value && typeof branchMetaRow.setting_value === 'object') {
                Object.assign(cloudProfileMetaMap, branchMetaRow.setting_value);
              }
            }
          }
        } catch (settingsErr) {
          console.warn('Could not fetch cloud user settings maps:', settingsErr);
        }

        if (!error && data) {
          const branchScopedDbUsers = activeBranch === 'ALL'
            ? (data as AppUser[])
            : (data as AppUser[]).filter(
                (dbUser) => dbUser && (!dbUser.branch || normalizeBranchKey(dbUser.branch) === normalizeBranchKey(activeBranch))
              );
          const merged = branchScopedDbUsers.map(dbUser => {
            const localUser = localSavedUsers.find(u => u.id === dbUser.id || u.name === dbUser.name);
            let userSpecificSaved: any = null;
            try {
              const uSaved = localStorage.getItem(`cafe_user_permissions_${dbUser.id}`) || localStorage.getItem(`cafe_user_permissions_${dbUser.name}`);
              if (uSaved) userSpecificSaved = JSON.parse(uSaved);
            } catch (e) {
              console.warn(e);
            }

            const perms = dbUser.permissions || cloudPermissionsMap[dbUser.id] || cloudPermissionsMap[dbUser.name] || userSpecificSaved || localUser?.permissions;
            const normalizedPerms = normalizePermissions(perms, dbUser.role, getRoleDefaults(dbUser.role));

            const cloudMeta = cloudProfileMetaMap[dbUser.id] || cloudProfileMetaMap[dbUser.name];
            const localMeta = localProfileMetaMap[dbUser.id] || localProfileMetaMap[dbUser.name];
            const resolvedEmploymentStatus = normalizeEmploymentStatus(
              dbUser.employment_status ||
              dbUser.employmentStatus ||
              cloudMeta?.employmentStatus ||
              localMeta?.employmentStatus ||
              localUser?.employment_status ||
              localUser?.employmentStatus
            );
            const resolvedStartDate = normalizeStartDate(
              dbUser.start_date ||
              dbUser.startDate ||
              cloudMeta?.startDate ||
              localMeta?.startDate ||
              localUser?.start_date ||
              localUser?.startDate
            );
            const resolvedBirthDate =
              dbUser.birth_date ||
              dbUser.birthDate ||
              cloudMeta?.birthDate ||
              localMeta?.birthDate ||
              localUser?.birth_date ||
              localUser?.birthDate ||
              '';

            // Auto-sync back to Supabase app_users table if permissions or profile columns are NULL/empty
            if (supabase) {
              const repairFields: Record<string, any> = {};
              if (!dbUser.permissions) {
                repairFields.permissions = buildSavePermissions(normalizedPerms);
              }
              if (!normalizeEmploymentStatus(dbUser.employment_status) && resolvedEmploymentStatus) {
                repairFields.employment_status = resolvedEmploymentStatus;
              }
              if (!normalizeStartDate(dbUser.start_date) && resolvedStartDate) {
                repairFields.start_date = resolvedStartDate;
              }
              if (!dbUser.birth_date && resolvedBirthDate) {
                repairFields.birth_date = resolvedBirthDate;
              }
              if (Object.keys(repairFields).length > 0) {
                supabase.from('app_users').update(repairFields).eq('id', dbUser.id).then(({ error: repairErr }) => {
                  if (repairErr) console.warn('Auto-repair app_users fields notice:', repairErr);
                });
              }
            }

            return {
              ...dbUser,
              permissions: normalizedPerms,
              ...(resolvedEmploymentStatus
                ? { employmentStatus: resolvedEmploymentStatus, employment_status: resolvedEmploymentStatus }
                : { employmentStatus: undefined, employment_status: undefined }),
              ...(resolvedStartDate
                ? { startDate: resolvedStartDate, start_date: resolvedStartDate }
                : { startDate: undefined, start_date: undefined }),
              ...(resolvedBirthDate
                ? { birthDate: resolvedBirthDate, birth_date: resolvedBirthDate }
                : {}),
            };
          });
          setUsers(merged);
          syncUsersToLocalStorage(merged, activeBranch);
        } else {
          setUsers(localSavedUsers.map(hydrateLocalUserMeta));
        }
      } catch (err) {
        console.warn('Error fetching users from Supabase:', err);
        setUsers(localSavedUsers.map(hydrateLocalUserMeta));
      }
    } else {
      // Offline mock data
      if (localSavedUsers.length > 0) {
        setUsers(localSavedUsers);
      } else {
        const defaultUsers: AppUser[] = [
          { id: '1', name: 'Admin', role: 'Admin', branch: activeBranch },
          { id: '2', name: 'Branch Manager', role: 'Branch Manager', branch: activeBranch },
          { id: '3', name: 'Barista', role: 'Barista', branch: activeBranch }
        ];
        setUsers(defaultUsers);
        if (activeBranch && activeBranch !== 'ALL') {
          localStorage.setItem(`cafe-app-users-${activeBranch}`, JSON.stringify(defaultUsers));
        }
      }
    }
    setIsLoading(false);
  };

  const loadAnnualLeaveQuotasData = useCallback(async () => {
    try {
      const loaded = await fetchAnnualLeaveQuotas();
      setAnnualLeaveQuotas(loaded);
    } catch (e) {
      console.warn('Error loading annual leave quotas:', e);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
    fetchRoleTemplates();
    loadAnnualLeaveQuotasData();
  }, [selectedBranchFilter, loadAnnualLeaveQuotasData]);

  const leaveQuotaYearOptions = useMemo(() => {
    const yearsSet = new Set<string>([
      ...STANDARD_LEAVE_QUOTA_YEARS,
      currentCalendarYear,
      String(parseInt(currentCalendarYear, 10) + 1),
      ...Object.keys(annualLeaveQuotas || {}),
      ...Object.keys(leaveQuotaDraft || {}),
    ]);
    return Array.from(yearsSet)
      .filter((y) => /^\d{4}$/.test(y))
      .sort()
      .reverse();
  }, [currentCalendarYear, annualLeaveQuotas, leaveQuotaDraft]);

  const isLeaveQuotasDirty = useMemo(() => {
    return JSON.stringify(leaveQuotaDraft) !== JSON.stringify(annualLeaveQuotas);
  }, [leaveQuotaDraft, annualLeaveQuotas]);

  const handleOpenLeaveQuotaModal = async () => {
    if (effectiveReadOnly) return;
    setLeaveQuotaSaveStatus(null);
    setJustSavedLeaveQuotas(false);
    setLeaveQuotaBranchFilter(loggedInBranch);
    setLeaveQuotaSearch('');
    setIsLeaveQuotaModalOpen(true);

    // Load latest quotas
    const latestQuotas = await fetchAnnualLeaveQuotas();
    setAnnualLeaveQuotas(latestQuotas);
    setLeaveQuotaDraft(JSON.parse(JSON.stringify(latestQuotas)));

    // Load staff accounts and strictly filter by loggedInBranch in filteredQuotaUsers
    let mergedUsers: AppUser[] = [...users];
    if (supabase) {
      try {
        const { data, error } = await supabase.from('app_users').select('*');
        if (!error && data && data.length > 0) {
          mergedUsers = data as AppUser[];
        }
      } catch (e) {
        console.warn('Could not load branch users for leave quotas:', e);
      }
    }

    if (typeof window !== 'undefined') {
      const keys = ['cafe-app-users-Rayong', 'cafe-app-users-Bangkok', 'cafe-app-users', 'app_users'];
      for (const k of keys) {
        try {
          const raw = localStorage.getItem(k);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed.forEach((u: any) => {
                if (u && u.name) {
                  const br = u.branch || (k.includes('Bangkok') ? 'Bangkok' : 'Rayong');
                  const exists = mergedUsers.some(
                    (ex) =>
                      (ex.id && u.id && ex.id === u.id) ||
                      (ex.name?.trim().toLowerCase() === u.name?.trim().toLowerCase() &&
                        normalizeBranchKey(ex.branch) === normalizeBranchKey(br))
                  );
                  if (!exists) {
                    mergedUsers.push({
                      id: u.id || `user-${u.name}-${br}`,
                      name: u.name,
                      role: u.role || 'Staff',
                      branch: br,
                      avatar: u.avatar || u.image,
                    });
                  }
                }
              });
            }
          }
        } catch (e) {}
      }
    }

    setAllUsersForQuotas(mergedUsers);
  };

  const handleDraftBirthDateChange = (emp: AppUser, rawBirthDate: string) => {
    const cleanDate = rawBirthDate.trim();
    const empKey = emp.id || `${emp.name.trim().toLowerCase()}__${normalizeBranchKey(emp.branch)}`;

    setLeaveQuotaDraft((prev) => {
      const next: AnnualLeaveQuotasByYear = { ...prev };
      const targetYears = new Set<string>([
        leaveQuotaYear,
        currentCalendarYear,
        ...Object.keys(prev || {}),
      ]);

      targetYears.forEach((yr) => {
        const existingQ = getEmployeeQuotaForYear(prev, yr, {
          id: emp.id,
          name: emp.name,
          branch: emp.branch,
        });
        const prevPassed = existingQ.birthDate ? isBirthdayPassedInYear(existingQ.birthDate, yr) : false;
        const nextPassed = cleanDate ? isBirthdayPassedInYear(cleanDate, yr) : false;

        let nextBirthday = existingQ.birthday;
        if (nextPassed) {
          nextBirthday = 0;
        } else if (prevPassed && !nextPassed && existingQ.birthday === 0) {
          nextBirthday = DEFAULT_ANNUAL_LEAVE_QUOTA.birthday;
        }

        next[yr] = {
          ...(next[yr] || {}),
          [empKey]: {
            ...existingQ,
            birthDate: cleanDate || undefined,
            birthday: nextBirthday,
            userName: emp.name,
            branch: emp.branch || loggedInBranch,
          },
        };
      });

      return next;
    });
    setLeaveQuotaSaveStatus(null);
  };

  const handleDraftQuotaChange = (
    emp: AppUser,
    year: string,
    field: 'vacation' | 'birthday' | 'personal' | 'sick',
    rawValue: string
  ) => {
    const parsedNum = rawValue === '' ? 0 : Math.max(0, Number(rawValue));
    const safeNum = Number.isFinite(parsedNum) ? parsedNum : 0;

    setLeaveQuotaDraft((prev) => {
      const current = getEmployeeQuotaForYear(prev, year, {
        id: emp.id,
        name: emp.name,
        branch: emp.branch,
        birthDate: emp.birthDate || emp.birth_date,
      });
      const empKey = emp.id || `${emp.name.trim().toLowerCase()}__${normalizeBranchKey(emp.branch)}`;
      const isBirthPassed = field === 'birthday' && current.birthDate && isBirthdayPassedInYear(current.birthDate, year);
      return {
        ...prev,
        [year]: {
          ...(prev[year] || {}),
          [empKey]: {
            ...current,
            [field]: isBirthPassed ? 0 : safeNum,
            userName: emp.name,
            branch: emp.branch || loggedInBranch,
          },
        },
      };
    });
    setLeaveQuotaSaveStatus(null);
  };

  const handleToggleIgnoreQuota = (emp: AppUser, year: string) => {
    setLeaveQuotaDraft((prev) => {
      const current = getEmployeeQuotaForYear(prev, year, {
        id: emp.id,
        name: emp.name,
        branch: emp.branch,
        birthDate: emp.birthDate || emp.birth_date,
      });
      const empKey = emp.id || `${emp.name.trim().toLowerCase()}__${normalizeBranchKey(emp.branch)}`;
      return {
        ...prev,
        [year]: {
          ...(prev[year] || {}),
          [empKey]: {
            ...current,
            ignored: !current.ignored,
            userName: emp.name,
            branch: emp.branch || loggedInBranch,
          },
        },
      };
    });
    setLeaveQuotaSaveStatus(null);
  };

  const leaveQuotaBranchOptions = useMemo(() => {
    const branchMap = new Map<string, string>();
    branchMap.set('rayong', 'Rayong');
    branchMap.set('bangkok', 'Bangkok');
    const source = allUsersForQuotas.length > 0 ? allUsersForQuotas : users;
    source.forEach((u) => {
      const b = (u.branch || '').trim();
      if (b) {
        const norm = normalizeBranchKey(b);
        if (!branchMap.has(norm)) {
          branchMap.set(norm, b);
        }
      }
    });
    return Array.from(branchMap.values());
  }, [allUsersForQuotas, users]);

  const leaveQuotaBranchLabel =
    leaveQuotaBranchFilter === 'ALL'
      ? 'ทุกสาขา (ทั้งหมด)'
      : normalizeBranchKey(leaveQuotaBranchFilter) === 'bangkok'
        ? 'สาขา กรุงเทพฯ (Bangkok)'
        : normalizeBranchKey(leaveQuotaBranchFilter) === 'rayong'
          ? 'สาขา ระยอง (Rayong)'
          : `สาขา ${leaveQuotaBranchFilter}`;

  const filteredQuotaUsers = useMemo(() => {
    const source = allUsersForQuotas.length > 0 ? allUsersForQuotas : users;
    const targetBranchKey = leaveQuotaBranchFilter === 'ALL' ? '' : normalizeBranchKey(leaveQuotaBranchFilter);
    return [...source]
      .filter((u) => {
        if (targetBranchKey && normalizeBranchKey(u.branch || 'Rayong') !== targetBranchKey) {
          return false;
        }
        if (leaveQuotaSearch.trim()) {
          const q = leaveQuotaSearch.trim().toLowerCase();
          const matchName = (u.name || '').toLowerCase().includes(q);
          const matchRole = (u.role || '').toLowerCase().includes(q);
          if (!matchName && !matchRole) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rankA = getRoleRank(a.role);
        const rankB = getRoleRank(b.role);
        if (rankA !== rankB) return rankA - rankB;
        return (a.name || '').localeCompare(b.name || '', 'th');
      });
  }, [allUsersForQuotas, users, leaveQuotaBranchFilter, leaveQuotaSearch]);

  const handleCopyQuotasFromPrevYear = () => {
    const prevYear = String(parseInt(leaveQuotaYear, 10) - 1);
    setLeaveQuotaDraft((prev) => {
      const updatedYearMap = { ...(prev[leaveQuotaYear] || {}) };
      filteredQuotaUsers.forEach((emp) => {
        const prevQuota = getEmployeeQuotaForYear(prev, prevYear, {
          id: emp.id,
          name: emp.name,
          branch: emp.branch,
        });
        const empKey = emp.id || `${emp.name.trim().toLowerCase()}__${normalizeBranchKey(emp.branch)}`;
        updatedYearMap[empKey] = {
          ...prevQuota,
          userName: emp.name,
          branch: emp.branch || loggedInBranch,
        };
      });
      return {
        ...prev,
        [leaveQuotaYear]: updatedYearMap,
      };
    });
    setLeaveQuotaSaveStatus({
      type: 'success',
      message: `คัดลอกข้อมูลจากปี ${prevYear} มายังปี ${leaveQuotaYear} แล้ว (กรุณากดปุ่ม "บันทึกข้อมูล" เพื่อบันทึกลงฐานข้อมูล)`,
    });
  };

  const handleResetYearQuotasToDefault = () => {
    setLeaveQuotaDraft((prev) => {
      const updatedYearMap = { ...(prev[leaveQuotaYear] || {}) };
      filteredQuotaUsers.forEach((emp) => {
        const empKey = emp.id || `${emp.name.trim().toLowerCase()}__${normalizeBranchKey(emp.branch)}`;
        const knownBirth = getEmployeeBirthDate(prev, emp);
        const passed = knownBirth ? isBirthdayPassedInYear(knownBirth, leaveQuotaYear) : false;
        updatedYearMap[empKey] = {
          ...DEFAULT_ANNUAL_LEAVE_QUOTA,
          birthday: passed ? 0 : DEFAULT_ANNUAL_LEAVE_QUOTA.birthday,
          ...(knownBirth ? { birthDate: knownBirth } : {}),
          ignored: false,
          userName: emp.name,
          branch: emp.branch || loggedInBranch,
        };
      });
      return {
        ...prev,
        [leaveQuotaYear]: updatedYearMap,
      };
    });
    setLeaveQuotaSaveStatus({
      type: 'success',
      message: `รีเซ็ตสิทธิ์วันลาปี ${leaveQuotaYear} ของรายชื่อที่แสดงเป็นค่ามาตรฐานแล้ว (กรุณากดปุ่ม "บันทึกข้อมูล" เพื่อบันทึกลงฐานข้อมูล)`,
    });
  };

  const handleSaveAllLeaveQuotas = async () => {
    if (effectiveReadOnly) return;
    setIsSavingLeaveQuotas(true);
    setLeaveQuotaSaveStatus(null);

    const allKnownUsers = allUsersForQuotas.length > 0 ? allUsersForQuotas : users;
    const sanitizedToSave: AnnualLeaveQuotasByYear = {};
    Object.entries(leaveQuotaDraft).forEach(([yr, yearMap]) => {
      sanitizedToSave[yr] = {};
      Object.entries(yearMap || {}).forEach(([empKey, q]) => {
        const matchedEmp = allKnownUsers.find(
          (u) => u.id === empKey || `${(u.name || '').trim().toLowerCase()}__${normalizeBranchKey(u.branch)}` === empKey
        );
        const birth = q?.birthDate || (matchedEmp ? getEmployeeBirthDate(leaveQuotaDraft, matchedEmp) : '');
        const passed = birth ? isBirthdayPassedInYear(birth, yr) : false;
        sanitizedToSave[yr][empKey] = sanitizeQuotaNumbers({
          ...q,
          ...(birth ? { birthDate: birth } : {}),
          birthday: passed ? 0 : q?.birthday,
          userName: q?.userName || matchedEmp?.name,
          branch: q?.branch || matchedEmp?.branch || loggedInBranch,
        });
      });
    });

    // Ensure every employee visible in the selected branch/year is saved explicitly (not only modified rows)
    const activeYearMap: YearLeaveQuotasMap = { ...(sanitizedToSave[leaveQuotaYear] || {}) };
    filteredQuotaUsers.forEach((emp) => {
      const empKey = emp.id || `${emp.name.trim().toLowerCase()}__${normalizeBranchKey(emp.branch)}`;
      const currentQ = getEmployeeQuotaForYear(sanitizedToSave, leaveQuotaYear, {
        id: emp.id,
        name: emp.name,
        branch: emp.branch,
        birthDate: emp.birthDate || emp.birth_date,
      });
      const birth = currentQ.birthDate || getEmployeeBirthDate(sanitizedToSave, emp);
      const passed = birth ? isBirthdayPassedInYear(birth, leaveQuotaYear) : false;
      activeYearMap[empKey] = sanitizeQuotaNumbers({
        ...currentQ,
        ...(birth ? { birthDate: birth } : {}),
        birthday: passed ? 0 : currentQ.birthday,
        userName: emp.name,
        branch: emp.branch || loggedInBranch,
      });
    });
    sanitizedToSave[leaveQuotaYear] = activeYearMap;

    const res = await saveAnnualLeaveQuotas(sanitizedToSave);

    if (supabase) {
      try {
        const logId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
        await supabase.from('audit_logs').insert({
          id: logId,
          branch: leaveQuotaBranchFilter === 'ALL' ? 'ALL' : leaveQuotaBranchFilter,
          timestamp: new Date().toISOString(),
          user_email: currentUser?.name || 'Admin',
          user_role: currentUser?.role || 'Admin',
          action: 'UPDATE_LEAVE_QUOTAS',
          details: `อัปเดตการตั้งค่าจำนวนวันลาประจำปี ${leaveQuotaYear} (${filteredQuotaUsers.length} พนักงาน) [${leaveQuotaBranchLabel}]`,
        });
      } catch (logErr) {
        console.warn('Audit log recording error:', logErr);
      }
    }

    setAnnualLeaveQuotas(sanitizedToSave);
    setLeaveQuotaDraft(JSON.parse(JSON.stringify(sanitizedToSave)));
    setIsSavingLeaveQuotas(false);

    if (res.success) {
      setJustSavedLeaveQuotas(true);
      setTimeout(() => {
        setJustSavedLeaveQuotas(false);
      }, 2500);
      setLeaveQuotaSaveStatus({
        type: 'success',
        message: `บันทึกข้อมูลจำนวนวันลาประจำปี ${leaveQuotaYear} สำเร็จเรียบร้อย (${filteredQuotaUsers.length} รายการ บน Supabase)`,
      });
      setTimeout(() => {
        setLeaveQuotaSaveStatus(null);
      }, 4000);
    } else {
      setLeaveQuotaSaveStatus({
        type: 'error',
        message: `บันทึกลงในเครื่องเรียบร้อยแล้ว (คลาวด์แจ้งเตือน: ${res.error || 'Unknown error'})`,
      });
    }
  };

  // Discord Notify Integration States & Handlers
  const [discordSettings, setDiscordSettings] = useState<any>({ ...DEFAULT_DISCORD_NOTIFY_SETTINGS });
  const [isSavingDiscord, setIsSavingDiscord] = useState(false);
  const [isTestingDiscord, setIsTestingDiscord] = useState(false);
  const [discordTestResult, setDiscordTestResult] = useState<{ status: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('discordNotifySettings');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setDiscordSettings(normalizeDiscordSettings(parsed));
      } catch (e) {
        console.warn(e);
      }
    }
    if (supabase) {
      const targetBr = branch || 'Rayong';
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('setting_key', 'discord_notify_settings')
        .eq('branch', targetBr)
        .maybeSingle()
        .then(({ data }) => {
          if (data?.setting_value && typeof data.setting_value === 'object') {
            const merged = normalizeDiscordSettings(data.setting_value);
            setDiscordSettings(merged);
            try { localStorage.setItem('discordNotifySettings', JSON.stringify(merged)); } catch {}
          }
        }, () => {});
    }
  }, [branch]);

  const handleSaveDiscordSettings = async () => {
    if (effectiveReadOnly) return;
    setIsSavingDiscord(true);
    setDiscordTestResult(null);
    try {
      localStorage.setItem('discordNotifySettings', JSON.stringify(discordSettings));
      
      // Save to Supabase if available
      if (supabase) {
        const { error } = await supabase.from('app_settings').upsert({
          branch: branch || 'Rayong',
          setting_key: 'discord_notify_settings',
          setting_value: discordSettings
        }, { onConflict: 'branch,setting_key' });
        if (error) {
          throw new Error(error.message);
        }
      }
      alert('บันทึกการตั้งค่า Discord Notify เรียบร้อยแล้ว!');
    } catch (e: any) {
      alert('มีข้อผิดพลาดในการบันทึก: ' + e.message);
    } finally {
      setIsSavingDiscord(false);
    }
  };

  const handleTestDiscordNotify = async () => {
    setIsTestingDiscord(true);
    setDiscordTestResult(null);
    try {
      if (!discordSettings.webhookUrl.trim()) {
        setDiscordTestResult({ status: 'error', message: 'กรุณากรอก Discord Webhook URL ก่อนทดสอบ' });
        return;
      }

      const response = await fetch(discordSettings.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          content: '\n🔔 ทดสอบการเชื่อมต่อระบบ Discord จากแอปพลิเคชัน Cafe Stock Manager สำเร็จแล้ว!'
        })
      });

      if (response.ok) {
        setDiscordTestResult({ status: 'success', message: 'เชื่อมต่อและส่งข้อความทดสอบไปยัง Discord สำเร็จแล้ว!' });
      } else {
        setDiscordTestResult({ status: 'error', message: `ส่งข้อความไม่สำเร็จ Status: ${response.status}` });
      }
    } catch (e: any) {
      setDiscordTestResult({ status: 'error', message: e.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์' });
    } finally {
      setIsTestingDiscord(false);
    }
  };

  // Telegram Bot Integration States & Handlers
  const [telegramSettings, setTelegramSettings] = useState<TelegramNotifySettings>({ ...DEFAULT_TELEGRAM_NOTIFY_SETTINGS });
  const [isSavingTelegram, setIsSavingTelegram] = useState(false);
  const [telegramSaveStatus, setTelegramSaveStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isTestingTelegram, setIsTestingTelegram] = useState(false);
  const [telegramTestResult, setTelegramTestResult] = useState<{ status: 'success' | 'error'; message: string } | null>(null);
  const [showTelegramToken, setShowTelegramToken] = useState(false);
  const [isDetectingTelegramChats, setIsDetectingTelegramChats] = useState(false);
  const [detectedTelegramChats, setDetectedTelegramChats] = useState<TelegramDetectedChat[] | null>(null);
  const [telegramDetectError, setTelegramDetectError] = useState<string | null>(null);

  useEffect(() => {
    setDetectedTelegramChats(null);
    setTelegramDetectError(null);
    setTelegramTestResult(null);
    setTelegramSaveStatus(null);

    const saved = localStorage.getItem(TELEGRAM_STORAGE_KEY);
    if (saved) {
      try {
        setTelegramSettings(normalizeTelegramSettings(JSON.parse(saved)));
      } catch (e) {
        console.warn(e);
      }
    } else {
      setTelegramSettings({ ...DEFAULT_TELEGRAM_NOTIFY_SETTINGS });
    }

    if (supabase) {
      const targetBr = branch || 'Rayong';
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('setting_key', 'telegram_notify_settings')
        .eq('branch', targetBr)
        .maybeSingle()
        .then(({ data }) => {
          if (data?.setting_value && typeof data.setting_value === 'object') {
            const merged = normalizeTelegramSettings(data.setting_value);
            setTelegramSettings(merged);
            try { localStorage.setItem(TELEGRAM_STORAGE_KEY, JSON.stringify(merged)); } catch {}
          }
        }, () => {});
    }
  }, [branch]);

  const handleSaveTelegramSettings = async () => {
    if (effectiveReadOnly) return;
    setIsSavingTelegram(true);
    setTelegramTestResult(null);
    setTelegramSaveStatus(null);
    try {
      const normalized = normalizeTelegramSettings(telegramSettings);
      setTelegramSettings(normalized);
      localStorage.setItem(TELEGRAM_STORAGE_KEY, JSON.stringify(normalized));

      if (supabase) {
        const { error } = await supabase.from('app_settings').upsert(
          {
            branch: branch || 'Rayong',
            setting_key: 'telegram_notify_settings',
            setting_value: normalized,
          },
          { onConflict: 'branch,setting_key' }
        );
        if (error) {
          throw new Error(error.message);
        }
      }

      setTelegramSaveStatus({
        type: 'success',
        message: `บันทึกการตั้งค่า Telegram Notify (สาขา ${branch || 'Rayong'}) เรียบร้อยแล้ว!`,
      });
    } catch (e: any) {
      setTelegramSaveStatus({
        type: 'error',
        message: 'มีข้อผิดพลาดในการบันทึก: ' + (e?.message || 'Unknown error'),
      });
    } finally {
      setIsSavingTelegram(false);
    }
  };

  const handleTestTelegramNotify = async () => {
    setIsTestingTelegram(true);
    setTelegramTestResult(null);
    try {
      const token = telegramSettings.botToken.trim();
      const chatId = telegramSettings.chatId.trim();
      if (!token) {
        setTelegramTestResult({ status: 'error', message: 'กรุณากรอก Telegram Bot Token ก่อนทดสอบ' });
        return;
      }
      if (!chatId) {
        setTelegramTestResult({ status: 'error', message: 'กรุณากรอก Chat ID ก่อนทดสอบ' });
        return;
      }

      const res = await sendTelegramTestMessage(token, chatId);
      if (res.success) {
        setTelegramTestResult({
          status: 'success',
          message: 'เชื่อมต่อและส่งข้อความทดสอบไปยัง Telegram สำเร็จแล้ว!',
        });
      } else {
        setTelegramTestResult({
          status: 'error',
          message: res.error || 'ส่งข้อความทดสอบไม่สำเร็จ',
        });
      }
    } finally {
      setIsTestingTelegram(false);
    }
  };

  const handleDetectTelegramChats = async () => {
    setIsDetectingTelegramChats(true);
    setTelegramDetectError(null);
    setDetectedTelegramChats(null);
    try {
      const token = telegramSettings.botToken.trim();
      if (!token) {
        setTelegramDetectError('กรุณากรอก Bot Token ก่อนค้นหา Chat ID');
        return;
      }
      const res = await detectTelegramChats(token);
      if (!res.success) {
        setTelegramDetectError(res.error || 'ไม่สามารถค้นหา Chat ID ได้');
        return;
      }
      setDetectedTelegramChats(res.chats);
      if (res.chats.length === 0) {
        setTelegramDetectError(
          'ยังไม่พบแชตล่าสุด — กรุณาส่งข้อความ /start ให้ Bot หรือพิมพ์ข้อความในกลุ่มที่มี Bot อยู่ แล้วกดค้นหาอีกครั้ง'
        );
      } else if (res.chats.length === 1 && !telegramSettings.chatId.trim()) {
        setTelegramSettings((prev) => ({ ...prev, chatId: res.chats[0].id }));
      }
    } finally {
      setIsDetectingTelegramChats(false);
    }
  };

  const handleToggleAllTelegramEvents = (enabled: boolean) => {
    if (effectiveReadOnly) return;
    setTelegramSettings((prev) => {
      const next = { ...prev };
      NOTIFICATION_EVENT_GROUPS.forEach((group) => {
        group.items.forEach((item) => {
          next[item.id] = enabled;
        });
      });
      return next;
    });
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (effectiveReadOnly) return;
    if (!formData.name.trim() || (!editingUser && !formData.password.trim())) {
      setUserSaveStatus({
        type: 'error',
        message: 'กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน'
      });
      return;
    }

    setIsSavingUser(true);
    setUserSaveStatus(null);

    const savePerms = buildSavePermissions(formData.permissions as UserPermissions);

    const targetUserId = editingUser ? editingUser.id : (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15));

    const targetBranch: Branch =
      formData.branch ||
      (editingUser?.branch && normalizeBranchKey(editingUser.branch) === 'bangkok'
        ? 'Bangkok'
        : editingUser?.branch && normalizeBranchKey(editingUser.branch) === 'rayong'
          ? 'Rayong'
          : undefined) ||
      (selectedBranchFilter !== 'ALL'
        ? (normalizeBranchKey(selectedBranchFilter) === 'bangkok' ? 'Bangkok' : 'Rayong')
        : (branch === 'Bangkok' || user?.branch === 'Bangkok' || currentUser?.branch === 'Bangkok' ? 'Bangkok' : 'Rayong'));

    const cleanBirthDate = (formData.birthDate || '').trim();
    const cleanEmploymentStatus = normalizeEmploymentStatus(formData.employmentStatus);
    const cleanStartDate = normalizeStartDate(formData.startDate);
    const payload: any = {
      id: targetUserId,
      name: formData.name.trim(),
      role: formData.role,
      avatar: formData.avatar ? formData.avatar.trim() : undefined,
      image: formData.avatar ? formData.avatar.trim() : undefined,
      birth_date: cleanBirthDate || undefined,
      birthDate: cleanBirthDate || undefined,
      employment_status: cleanEmploymentStatus || undefined,
      employmentStatus: cleanEmploymentStatus || undefined,
      start_date: cleanStartDate || undefined,
      startDate: cleanStartDate || undefined,
      permissions: savePerms,
      branch: targetBranch
    };

    if (!editingUser) {
      payload.password = formData.password;
    }

    let isSuccess = false;
    let errorMessage = '';

    // 1. Save to Supabase
    if (supabase) {
      try {
        if (editingUser) {
          const updatePayload: Record<string, any> = {
            name: payload.name,
            role: payload.role,
            avatar: payload.avatar,
            image: payload.image,
            birth_date: cleanBirthDate || null,
            employment_status: cleanEmploymentStatus || null,
            start_date: cleanStartDate || null,
            permissions: payload.permissions,
            ...(payload.branch ? { branch: payload.branch } : {})
          };
          let { error: updateError } = await supabase
            .from('app_users')
            .update(updatePayload)
            .eq('id', editingUser.id);

          if (updateError && (updateError.code === '42703' || updateError.code === 'PGRST204' || updateError.message?.includes('column'))) {
            const avatarUpdate: Record<string, any> = {
              name: payload.name,
              role: payload.role,
              avatar: payload.avatar,
              image: payload.image,
              permissions: payload.permissions,
              ...(payload.branch ? { branch: payload.branch } : {})
            };
            const avatarRetry = await supabase.from('app_users').update(avatarUpdate).eq('id', editingUser.id);
            updateError = avatarRetry.error;
            if (updateError && (updateError.code === '42703' || updateError.code === 'PGRST204' || updateError.message?.includes('column'))) {
              const coreUpdate: Record<string, any> = {
                name: payload.name,
                role: payload.role,
                permissions: payload.permissions,
                ...(payload.branch ? { branch: payload.branch } : {})
              };
              const retryRes = await supabase.from('app_users').update(coreUpdate).eq('id', editingUser.id);
              updateError = retryRes.error;
            }
          }

          if (updateError) {
            console.warn('Supabase update app_users error:', updateError);
            errorMessage = updateError.message;
          } else {
            isSuccess = true;
          }
        } else {
          const dbInsertPayload: Record<string, any> = {
            id: payload.id,
            name: payload.name,
            role: payload.role,
            password: payload.password,
            avatar: payload.avatar,
            image: payload.image,
            birth_date: cleanBirthDate || null,
            employment_status: cleanEmploymentStatus || null,
            start_date: cleanStartDate || null,
            permissions: payload.permissions,
            branch: payload.branch
          };
          let { data: insertData, error: insertError } = await supabase
            .from('app_users')
            .insert(dbInsertPayload)
            .select();

          if (insertError && (insertError.code === '42703' || insertError.code === 'PGRST204' || insertError.message?.includes('column'))) {
            const avatarPayload: Record<string, any> = {
              id: payload.id,
              name: payload.name,
              role: payload.role,
              password: payload.password,
              avatar: payload.avatar,
              image: payload.image,
              permissions: payload.permissions,
              branch: payload.branch
            };
            const avatarRetry = await supabase.from('app_users').insert(avatarPayload).select();
            insertData = avatarRetry.data;
            insertError = avatarRetry.error;
            if (insertError && (insertError.code === '42703' || insertError.code === 'PGRST204' || insertError.message?.includes('column'))) {
              const corePayload: Record<string, any> = {
                id: payload.id,
                name: payload.name,
                role: payload.role,
                password: payload.password,
                permissions: payload.permissions,
                branch: payload.branch
              };
              const retryRes = await supabase.from('app_users').insert(corePayload).select();
              insertData = retryRes.data;
              insertError = retryRes.error;
            }
          }

          if (insertError) {
            console.warn('Supabase insert user error:', insertError);
            errorMessage = insertError.message;
          } else {
            isSuccess = true;
            if (insertData && insertData[0]) {
              payload.id = insertData[0].id;
            }
          }
        }

        // 2. Cloud Backup of permissions & profile meta (employmentStatus, startDate, birthDate) in app_settings
        try {
          const { data: existingRows } = await supabase
            .from('app_settings')
            .select('branch, setting_key, setting_value')
            .in('setting_key', ['user_permissions_map', 'user_profile_meta_map']);

          const branchPermRow = (existingRows || []).find((r: any) => r.setting_key === 'user_permissions_map' && r.branch === targetBranch);
          const currentMap: Record<string, any> = (branchPermRow?.setting_value && typeof branchPermRow.setting_value === 'object')
            ? { ...branchPermRow.setting_value }
            : {};
          currentMap[payload.id] = savePerms;
          currentMap[payload.name] = savePerms;

          const branchMetaRow = (existingRows || []).find((r: any) => r.setting_key === 'user_profile_meta_map' && r.branch === targetBranch);
          const currentMetaMap: Record<string, UserProfileMetaEntry> = (branchMetaRow?.setting_value && typeof branchMetaRow.setting_value === 'object')
            ? { ...branchMetaRow.setting_value }
            : {};
          const nextMetaEntry: UserProfileMetaEntry = {
            employmentStatus: cleanEmploymentStatus,
            startDate: cleanStartDate,
            birthDate: cleanBirthDate,
          };
          currentMetaMap[payload.id] = nextMetaEntry;
          currentMetaMap[payload.name] = nextMetaEntry;

          await supabase
            .from('app_settings')
            .upsert([
              {
                branch: targetBranch,
                setting_key: 'user_permissions_map',
                setting_value: currentMap
              },
              {
                branch: targetBranch,
                setting_key: 'user_profile_meta_map',
                setting_value: currentMetaMap
              }
            ], { onConflict: 'branch,setting_key' });
        } catch (cloudBackupErr) {
          console.warn('Cloud permissions/profile meta backup notice:', cloudBackupErr);
        }

        // 3. Record to Supabase audit_logs
        try {
          const logId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
          const metaSuffix = [
            cleanEmploymentStatus ? `สถานะ: ${cleanEmploymentStatus}` : '',
            cleanStartDate ? `เริ่มงาน: ${cleanStartDate}` : '',
          ].filter(Boolean).join(', ');
          await supabase.from('audit_logs').insert({
            id: logId,
            branch: targetBranch,
            timestamp: new Date().toISOString(),
            user_email: currentUser?.name || 'Admin',
            user_role: currentUser?.role || 'Admin',
            action: editingUser ? 'UPDATE_USER_PERMISSIONS' : 'CREATE_USER',
            details: `${editingUser ? 'แก้ไขผู้ใช้และสิทธิ์การเข้าถึง' : 'เพิ่มผู้ใช้งานใหม่'}: ${formData.name} (${formData.role}) [สาขา: ${targetBranch}${metaSuffix ? `, ${metaSuffix}` : ''}]`
          });
        } catch (logErr) {
          console.warn('Audit log recording error:', logErr);
        }
      } catch (err: any) {
        console.error('Error saving user to Supabase:', err);
        errorMessage = err.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ Supabase';
      }
    }

    // 4. Always save user-specific permissions & profile meta to LocalStorage for instant and reliable persistence
    try {
      localStorage.setItem(`cafe_user_permissions_${payload.id}`, JSON.stringify(savePerms));
      localStorage.setItem(`cafe_user_permissions_${payload.name}`, JSON.stringify(savePerms));
      const localMetaMap = readLocalProfileMetaMap();
      const metaEntry: UserProfileMetaEntry = {
        employmentStatus: cleanEmploymentStatus,
        startDate: cleanStartDate,
        birthDate: cleanBirthDate,
      };
      localMetaMap[payload.id] = metaEntry;
      localMetaMap[payload.name] = metaEntry;
      writeLocalProfileMetaMap(localMetaMap);
    } catch (e) {
      console.warn(e);
    }

    // 4.5 Persist per-user Annual Leave Quotas & birthDate if modified or creating a new user
    if (isUserQuotaDirty || !editingUser || cleanBirthDate) {
      try {
        const nextAnnualQuotas: AnnualLeaveQuotasByYear = { ...annualLeaveQuotas };
        (Object.entries(userQuotaDraft) as [string, EmployeeAnnualLeaveQuota][]).forEach(([yr, q]) => {
          const passed = cleanBirthDate ? isBirthdayPassedInYear(cleanBirthDate, yr) : false;
          nextAnnualQuotas[yr] = {
            ...(nextAnnualQuotas[yr] || {}),
            [payload.id]: sanitizeQuotaNumbers({
              ...q,
              ...(cleanBirthDate ? { birthDate: cleanBirthDate } : {}),
              birthday: passed ? 0 : q.birthday,
              userName: payload.name,
              branch: targetBranch,
            }),
          };
        });
        await saveAnnualLeaveQuotas(nextAnnualQuotas);
        setAnnualLeaveQuotas(nextAnnualQuotas);
      } catch (quotaErr) {
        console.warn('Save per-user annual leave quota error:', quotaErr);
      }
    }

    // 5. Update local state and localStorage (strictly separated per branch)
    let updatedUsers = [...users];
    if (editingUser) {
      updatedUsers = updatedUsers.map(u => u.id === editingUser.id ? { ...u, ...payload } : u);
      if (selectedBranchFilter !== 'ALL' && normalizeBranchKey(targetBranch) !== normalizeBranchKey(selectedBranchFilter)) {
        updatedUsers = updatedUsers.filter(u => u.id !== editingUser.id);
      }
    } else if (selectedBranchFilter === 'ALL' || normalizeBranchKey(targetBranch) === normalizeBranchKey(selectedBranchFilter)) {
      updatedUsers.push({ ...payload });
    }
    setUsers(updatedUsers);
    syncUsersToLocalStorage(updatedUsers, selectedBranchFilter);

    // Ensure moved/created user is removed from old branch cache & added to target branch cache
    if (typeof window !== 'undefined') {
      try {
        if (editingUser?.branch && normalizeBranchKey(editingUser.branch) !== normalizeBranchKey(targetBranch)) {
          const oldBr: Branch = normalizeBranchKey(editingUser.branch) === 'bangkok' ? 'Bangkok' : 'Rayong';
          const oldRaw = localStorage.getItem(`cafe-app-users-${oldBr}`);
          if (oldRaw) {
            const parsedOld = JSON.parse(oldRaw);
            if (Array.isArray(parsedOld)) {
              localStorage.setItem(
                `cafe-app-users-${oldBr}`,
                JSON.stringify(parsedOld.filter((u: any) => u && u.id !== editingUser.id))
              );
            }
          }
        }
        const targetRaw = localStorage.getItem(`cafe-app-users-${targetBranch}`);
        const parsedTarget = targetRaw ? JSON.parse(targetRaw) : [];
        const cleanTarget = Array.isArray(parsedTarget)
          ? parsedTarget.filter((u: any) => u && u.id !== payload.id && (!u.branch || normalizeBranchKey(u.branch) === normalizeBranchKey(targetBranch)))
          : [];
        cleanTarget.push({ ...payload });
        localStorage.setItem(`cafe-app-users-${targetBranch}`, JSON.stringify(cleanTarget));
      } catch {}
    }

    // 6. Check if we just updated the currently logged in user
    if (editingUser && currentUser && (currentUser.name === editingUser.name || currentUser.name === payload.name) && onCurrentUserUpdated) {
      onCurrentUserUpdated({
        name: payload.name,
        role: payload.role,
        permissions: payload.permissions
      });
    }

    setIsSavingUser(false);
    setJustSavedUser(true);
    setIsUserFormDirty(false);
    setIsUserQuotaDirty(false);

    if (errorMessage && !isSuccess && supabase) {
      setUserSaveStatus({
        type: 'error',
        message: `บันทึกลงในเครื่องเรียบร้อยแล้ว (พบข้อผิดพลาดบนคลาวด์: ${errorMessage})`
      });
    } else {
      setUserSaveStatus({
        type: 'success',
        message: `บันทึกข้อมูลและสิทธิ์การเข้าถึงของ "${formData.name}" (${targetBranch}) สำเร็จเรียบร้อย`
      });
    }

    setTimeout(() => {
      setJustSavedUser(false);
    }, 2500);

    setTimeout(() => {
      setIsFormOpen(false);
      setEditingUser(null);
      setActiveModalTab('general');
      setUserSaveStatus(null);
      const defaultPerms = applyRoleDefaults('Barista');
      const resetBranch: Branch =
        selectedBranchFilter === 'Bangkok'
          ? 'Bangkok'
          : selectedBranchFilter === 'Rayong'
            ? 'Rayong'
            : (branch === 'Bangkok' || user?.branch === 'Bangkok' || currentUser?.branch === 'Bangkok' ? 'Bangkok' : 'Rayong');
      setFormData({ name: '', role: 'Barista', branch: resetBranch, password: '', avatar: '', birthDate: '', employmentStatus: '', startDate: '', permissions: defaultPerms });
      fetchUsers();
    }, 1200);
  };

  const handleSavePassword = async (e: React.FormEvent, userId: string) => {
    e.preventDefault();
    if (effectiveReadOnly) return;
    if (!passwordForm.password.trim()) {
      alert('Password cannot be empty');
      return;
    }

    if (supabase) {
      await supabase.from('app_users').update({ password: passwordForm.password }).eq('id', userId);
    }
    const updatedUsers = users.map(u => u.id === userId ? { ...u, password: passwordForm.password } : u);
    setUsers(updatedUsers);
    syncUsersToLocalStorage(updatedUsers, selectedBranchFilter);

    setIsChangingPassword(null);
    setPasswordForm({ password: '' });
  };

  const handleDeleteUser = async (id: string, name: string) => {
    if (effectiveReadOnly) return;
    if (name === 'Admin') {
      return;
    }
    setUserToDelete({ id, name });
  };
  
  const confirmDeleteUser = async () => {
    if (effectiveReadOnly) return;
    if (!userToDelete) return;
    const { id } = userToDelete;
    
    if (supabase) {
      const { error } = await supabase.from('app_users').delete().eq('id', id);
      if (error) {
        console.warn('Error deleting user:', error);
      } else {
        fetchUsers();
      }
    }
    const updatedUsers = users.filter(u => u.id !== id);
    setUsers(updatedUsers);
    syncUsersToLocalStorage(updatedUsers, selectedBranchFilter);
    setUserToDelete(null);
  };

  const openEditForm = (user: AppUser) => {
    if (effectiveReadOnly) return;
    setEditingUser(user);
    // Retrieve existing permissions from user object or local backup
    let existingPermissions = user.permissions;
    if (!existingPermissions) {
      try {
        const uSaved = localStorage.getItem(`cafe_user_permissions_${user.id}`) || localStorage.getItem(`cafe_user_permissions_${user.name}`);
        if (uSaved) existingPermissions = JSON.parse(uSaved);
      } catch (e) {
        console.warn(e);
      }
    }
    const normalized = normalizePermissions(existingPermissions, user.role, getRoleDefaults(user.role));
    const existingBirthDate = getEmployeeBirthDate(annualLeaveQuotas, user);
    const localMeta = readLocalProfileMetaMap();
    const fallbackMeta = localMeta[user.id] || localMeta[user.name];
    const existingEmploymentStatus = normalizeEmploymentStatus(
      user.employmentStatus || user.employment_status || fallbackMeta?.employmentStatus
    );
    const existingStartDate = normalizeStartDate(
      user.startDate || user.start_date || fallbackMeta?.startDate
    );
    const existingBranch: Branch =
      normalizeBranchKey(user.branch) === 'bangkok'
        ? 'Bangkok'
        : normalizeBranchKey(user.branch) === 'rayong'
          ? 'Rayong'
          : selectedBranchFilter === 'Bangkok'
            ? 'Bangkok'
            : 'Rayong';
    setFormData({
      name: user.name,
      role: user.role as UserRole,
      branch: existingBranch,
      password: '',
      avatar: user.avatar || user.image || '',
      birthDate: existingBirthDate,
      employmentStatus: existingEmploymentStatus,
      startDate: existingStartDate,
      permissions: normalized
    });
    const draftQuotas: Record<string, EmployeeAnnualLeaveQuota> = {};
    leaveQuotaYearOptions.forEach((yr) => {
      draftQuotas[yr] = getEmployeeQuotaForYear(annualLeaveQuotas, yr, {
        id: user.id,
        name: user.name,
        branch: user.branch,
        birthDate: existingBirthDate,
      });
    });
    setUserQuotaDraft(draftQuotas);
    setUserQuotaYear(currentCalendarYear);
    setIsUserQuotaDirty(false);
    setIsUserFormDirty(false);
    setJustSavedUser(false);
    setUserSaveStatus(null);
    setActiveModalTab('general');
    setIsFormOpen(true);
  };

  // Helper for generating member avatar gradient backgrounds matching reference design
  const getAvatarGradient = (name: string, index: number = 0) => {
    const gradients = [
      'linear-gradient(135deg, #1E3D52 0%, #2D4A49 100%)', // Crenn Teal
      'linear-gradient(135deg, #0284C7 0%, #0369A1 100%)', // Ocean Blue
      'linear-gradient(135deg, #7C3AED 0%, #6D28D9 100%)', // Purple
      'linear-gradient(135deg, #D97706 0%, #B45309 100%)', // Amber
      'linear-gradient(135deg, #059669 0%, #047857 100%)', // Emerald
      'linear-gradient(135deg, #E11D48 0%, #BE123C 100%)', // Rose
      'linear-gradient(135deg, #4F46E5 0%, #4338CA 100%)', // Indigo
    ];
    let charCodeSum = 0;
    for (let i = 0; i < (name || '').length; i++) {
      charCodeSum += name.charCodeAt(i);
    }
    return gradients[(charCodeSum + index) % gradients.length];
  };

  // Helper for role badge styling with single-line whitespace discipline
  const renderRoleBadge = (role: string) => {
    const r = (role || '').toUpperCase();
    const badgeStyle = "whitespace-nowrap max-w-full truncate inline-flex items-center justify-center font-bold tracking-[0.04em] uppercase px-1.5 py-0.5 rounded-[5px] text-[9.5px] md:text-[10.5px] leading-tight";
    
    if (r === 'ADMIN' || r === 'OWNER' || r === 'CO-FOUNDER' || r === 'COFOUNDER') {
      return (
        <span className={`bg-[#2D4A49] text-white shadow-2xs ${badgeStyle}`}>
          {role}
        </span>
      );
    }
    if (r === 'BRANCH MANAGER') {
      return (
        <span className={`bg-[#E8F3F2] text-[#5A8A88] border border-[#B8D4D2] ${badgeStyle}`}>
          {role}
        </span>
      );
    }
    return (
      <span className={`bg-[#F0F5F4] text-[#6B8F8E] border border-[#D4E4E3] ${badgeStyle}`}>
        {role}
      </span>
    );
  };

  const sortedUsers = [...users].sort((a, b) => {
    const rankA = getRoleRank(a.role);
    const rankB = getRoleRank(b.role);
    if (rankA !== rankB) return rankA - rankB;
    return a.name.localeCompare(b.name, 'th');
  });

  return (
    <div className="w-full max-w-md md:max-w-4xl lg:max-w-6xl mx-auto space-y-6 animate-in fade-in duration-300 pb-28">
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          SUB-PAGE HEADER CARD (CRENN UI STANDARD)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-[0_2px_8px_rgba(90,138,136,0.08)] border border-[#D4E4E3]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
            {/* Icon badge */}
            <div className="w-9 h-9 rounded-[10px] bg-[#E8F3F2] border border-[#D4E4E3] flex items-center justify-center text-[#5A8A88] shrink-0">
              <Shield size={18} className="text-[#5A8A88]" />
            </div>

            {/* Title & Subtitle */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-[14px] md:text-[15px] font-[700] text-[#2D4A49] tracking-tight leading-snug">
                  User Security Settings
                </h1>
                <span className="text-[10px] md:text-[11px] font-[600] px-[7px] py-[2px] rounded-[5px] bg-[#E8F3F2] text-[#5A8A88] border border-[#D4E4E3] whitespace-nowrap">
                  สาขา {branch}
                </span>
                {effectiveReadOnly && (
                  <span className="text-[10px] md:text-[11px] font-[600] px-[7px] py-[2px] rounded-[5px] bg-amber-50 border border-amber-200 text-amber-700 whitespace-nowrap">
                    Read-Only (ดูอย่างเดียว)
                  </span>
                )}
              </div>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E] leading-relaxed mt-0.5">
                จัดการบัญชีผู้ใช้งาน เพิ่ม แก้ไข หรือลบบัญชี รวมถึงกำหนดสิทธิ์การใช้งานแอปพลิเคชัน
              </p>
            </div>
          </div>

          {!isFormOpen && !effectiveReadOnly && (
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-start lg:justify-end gap-2 sm:pl-[48px] lg:pl-0 shrink-0">
              {/* ปุ่มตั้งค่าจำนวนวันลาประจำปีของพนักงาน */}
              <button
                type="button"
                onClick={handleOpenLeaveQuotaModal}
                className="flex items-center justify-center gap-1.5 h-[38px] md:h-[32px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium px-3 rounded-[8px] transition-all cursor-pointer shadow-2xs whitespace-nowrap"
                title="ตั้งค่าจำนวนวันลาประจำปีของพนักงานแต่ละคน"
              >
                <Calendar size={13} className="text-[#5A8A88] shrink-0" />
                <span>ตั้งค่าวันลาประจำปี</span>
              </button>

              {/* ปุ่ม Setting สำหรับ ตั้งค่า Default ของ Authority ตามตำแหน่ง */}
              <button 
                type="button"
                onClick={() => {
                  const role = 'Barista';
                  setSelectedTemplateRole(role);
                  const cur = normalizePermissions(roleTemplates[role], role);
                  setTemplateForm(cur);
                  templateSave.setIsDirty(false);
                  setIsTemplateModalOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 h-[38px] md:h-[32px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium px-3 rounded-[8px] transition-all cursor-pointer shadow-2xs whitespace-nowrap"
                title="ตั้งค่า Default ของ Authority ตามตำแหน่ง"
              >
                <Settings size={13} className="text-[#5A8A88] shrink-0" />
                <span>ตั้งค่า Default ตามตำแหน่ง</span>
              </button>

              <button 
                type="button"
                onClick={() => {
                  setEditingUser(null);
                  const defaultPerms = getRoleDefaults('Barista');
                  const defaultBranch: Branch =
                    selectedBranchFilter === 'Bangkok'
                      ? 'Bangkok'
                      : selectedBranchFilter === 'Rayong'
                        ? 'Rayong'
                        : (branch === 'Bangkok' || user?.branch === 'Bangkok' || currentUser?.branch === 'Bangkok' ? 'Bangkok' : 'Rayong');
                  setFormData({ name: '', role: 'Barista', branch: defaultBranch, password: '', avatar: '', birthDate: '', employmentStatus: '', startDate: '', permissions: defaultPerms });
                  const newDraft: Record<string, EmployeeAnnualLeaveQuota> = {};
                  leaveQuotaYearOptions.forEach((yr) => {
                    newDraft[yr] = { ...DEFAULT_ANNUAL_LEAVE_QUOTA };
                  });
                  setUserQuotaDraft(newDraft);
                  setUserQuotaYear(currentCalendarYear);
                  setIsUserQuotaDirty(false);
                  setIsUserFormDirty(false);
                  setJustSavedUser(false);
                  setUserSaveStatus(null);
                  setActiveModalTab('general');
                  setIsFormOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-[32px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[12px] md:text-[11px] font-[600] px-3.5 rounded-[8px] transition-all cursor-pointer shadow-xs whitespace-nowrap"
              >
                <Plus size={14} className="text-white shrink-0" />
                <span>เพิ่มผู้ใช้งานใหม่</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* User Form Card (Add/Edit) */}
      {isFormOpen && !effectiveReadOnly && (
        <form onSubmit={handleSaveUser} className="bg-white border border-[#D4E4E3] rounded-2xl p-5 sm:p-6 shadow-[0_4px_20px_rgba(45,74,73,0.1)] animate-in fade-in zoom-in-95 duration-200">
          {/* Header Card with Centered Profile Avatar & Badge Icon matching image_e9eedba6.png */}
          <div className="relative pt-2 pb-5 mb-5 border-b border-[#E2EAE9] flex flex-col items-center text-center">
            <button 
              type="button" 
              onClick={() => setIsFormOpen(false)} 
              title="ปิด"
              aria-label="ปิด"
              className="absolute top-0 right-0 w-8 h-8 rounded-full text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] flex items-center justify-center transition-colors cursor-pointer"
            >
              <X size={18} />
            </button>

            {/* Avatar Circle Container with Yellow Badge Pencil Icon */}
            <div className="relative mb-3 group">
              <div 
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-full overflow-hidden border-4 border-white shadow-[0_4px_16px_rgba(45,74,73,0.18)] flex items-center justify-center transition-transform duration-200"
                style={{
                  background: (formData.avatar || editingUser?.avatar || editingUser?.image) ? '#F0F5F4' : getAvatarGradient(formData.name || 'User')
                }}
              >
                {formData.avatar ? (
                  <img 
                    src={formData.avatar} 
                    alt={formData.name} 
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                ) : (editingUser?.avatar || editingUser?.image) ? (
                  <img 
                    src={editingUser.avatar || editingUser.image} 
                    alt={formData.name} 
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-2xl sm:text-3xl font-extrabold text-white uppercase tracking-wider font-sans select-none drop-shadow-sm">
                    {formData.name ? formData.name.charAt(0) : 'U'}
                  </span>
                )}
              </div>

              {/* Edit Pencil Badge Icon */}
              <button
                type="button"
                onClick={() => {
                  setActiveModalTab('general');
                  setTimeout(() => {
                    const avatarInput = document.getElementById('user-avatar-input');
                    if (avatarInput) avatarInput.focus();
                  }, 50);
                }}
                className="absolute bottom-0 right-0 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#F59E0B] hover:bg-[#D97706] text-white border-2 border-white shadow-md flex items-center justify-center transition-all cursor-pointer hover:scale-110 z-10"
                title="คลิกเพื่อตั้งค่า/วาง URL รูปภาพโปรไฟล์"
              >
                <Pencil size={13} />
              </button>
            </div>

            {/* Large User Name & Role/Email Subtitle */}
            <h3 className="font-extrabold text-[17px] sm:text-[19px] text-[#2D4A49] leading-tight tracking-tight">
              {formData.name || (editingUser ? editingUser.name : 'เพิ่มผู้ใช้งานใหม่')}
            </h3>
            <div className="flex items-center gap-1.5 mt-1.5 flex-wrap justify-center">
              {renderRoleBadge(formData.role)}
              {renderEmploymentStatusBadge(formData.employmentStatus)}
              <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-medium">
                {formData.name ? `${formData.name.toLowerCase().replace(/\s+/g, '')}@crenn.cafe` : 'member@crenn.cafe'}
              </span>
            </div>
          </div>

          {/* Tab Navigation inside Edit Modal */}
          <div className="flex items-center gap-1 mb-4 p-0.5 bg-[#F0F5F4] rounded-[8px] border border-[#D4E4E3] w-fit flex-wrap">
            <button
              type="button"
              onClick={() => setActiveModalTab('general')}
              className={`flex items-center gap-1.5 min-h-[34px] md:min-h-0 px-3 py-1.5 rounded-[6px] text-[10px] md:text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeModalTab === 'general'
                  ? 'bg-[#5A8A88] text-white shadow-xs'
                  : 'text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2]'
              }`}
            >
              <User size={13} />
              <span>ข้อมูลทั่วไป</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModalTab('permissions')}
              className={`flex items-center gap-1.5 min-h-[34px] md:min-h-0 px-3 py-1.5 rounded-[6px] text-[10px] md:text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeModalTab === 'permissions'
                  ? 'bg-[#5A8A88] text-white shadow-xs'
                  : 'text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2]'
              }`}
            >
              <Shield size={13} />
              <span>สิทธิ์การเข้าถึง</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveModalTab('leaveQuota')}
              className={`flex items-center gap-1.5 min-h-[34px] md:min-h-0 px-3 py-1.5 rounded-[6px] text-[10px] md:text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeModalTab === 'leaveQuota'
                  ? 'bg-[#5A8A88] text-white shadow-xs'
                  : 'text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2]'
              }`}
            >
              <Calendar size={13} />
              <span>วันลาประจำปี</span>
            </button>
          </div>

          {/* TAB 1 — ข้อมูลทั่วไป */}
          {activeModalTab === 'general' && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">Username</label>
                  <input
                    type="text"
                    required
                    className="w-full h-[38px] md:h-[32px] px-3 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88] focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white transition-all font-medium"
                    value={formData.name}
                    onChange={(e) => {
                      setIsUserFormDirty(true);
                      setFormData(prev => ({ ...prev, name: e.target.value }));
                    }}
                  />
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">Role</label>
                  <select
                    className="w-full h-[38px] md:h-[32px] px-2.5 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/20 focus:border-[#5A8A88] outline-none bg-white text-[10px] md:text-[11px] font-medium text-[#2D4A49] transition-all cursor-pointer"
                    value={formData.role}
                    onChange={(e) => {
                      setIsUserFormDirty(true);
                      const newRole = e.target.value as any;
                      const roleDefaults = getRoleDefaults(newRole);
                      setFormData(prev => ({ 
                        ...prev, 
                        role: newRole,
                        permissions: roleDefaults
                      }));
                    }}
                  >
                    {allAvailableRoles.map(role => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">สาขา (Branch)</label>
                  <select
                    className="w-full h-[38px] md:h-[32px] px-2.5 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/20 focus:border-[#5A8A88] outline-none bg-white text-[10px] md:text-[11px] font-medium text-[#2D4A49] transition-all cursor-pointer"
                    value={formData.branch}
                    onChange={(e) => {
                      setIsUserFormDirty(true);
                      setFormData(prev => ({ ...prev, branch: e.target.value as Branch }));
                    }}
                  >
                    <option value="Rayong">📍 สาขาระยอง (Rayong)</option>
                    <option value="Bangkok">📍 สาขากรุงเทพฯ (Bangkok)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">URL รูปภาพโปรไฟล์ (Avatar)</label>
                  <input
                    id="user-avatar-input"
                    type="url"
                    placeholder="https://example.com/avatar.png (ใส่ URL รูปภาพโปรไฟล์)"
                    className="w-full h-[38px] md:h-[32px] px-3 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88] focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white transition-all"
                    value={formData.avatar}
                    onChange={(e) => {
                      setIsUserFormDirty(true);
                      setFormData(prev => ({ ...prev, avatar: e.target.value }));
                    }}
                  />
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    สถานะพนักงาน (Employment Status)
                  </label>
                  <select
                    className="w-full h-[38px] md:h-[32px] px-2.5 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/20 focus:border-[#5A8A88] outline-none bg-white text-[10px] md:text-[11px] font-medium text-[#2D4A49] transition-all cursor-pointer"
                    value={formData.employmentStatus}
                    onChange={(e) => {
                      setIsUserFormDirty(true);
                      setFormData(prev => ({
                        ...prev,
                        employmentStatus: normalizeEmploymentStatus(e.target.value)
                      }));
                    }}
                  >
                    <option value="">-- เลือกสถานะพนักงาน --</option>
                    {EMPLOYMENT_STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>
                        {status}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    วันที่เริ่มเข้าทำงาน (Start Date)
                  </label>
                  <input
                    type="date"
                    className="w-full h-[38px] md:h-[32px] px-3 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/20 focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] font-medium text-[#2D4A49] bg-white transition-all tabular-nums cursor-pointer"
                    value={formData.startDate}
                    onChange={(e) => {
                      setIsUserFormDirty(true);
                      setFormData(prev => ({
                        ...prev,
                        startDate: normalizeStartDate(e.target.value)
                      }));
                    }}
                  />
                  {formData.startDate && (
                    <p className="text-[10px] md:text-[11px] text-[#5A8A88] font-medium mt-1 tabular-nums">
                      เริ่มงาน: {formatStartDateDisplay(formData.startDate)} • {calcTenureSummary(formData.startDate)}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    🎂 วันเกิดพนักงาน (วันที่ / เดือน)
                  </label>
                  <BirthDayMonthPicker
                    value={formData.birthDate}
                    onChange={(nextDate) => {
                      setIsUserFormDirty(true);
                      setIsUserQuotaDirty(true);
                      setFormData(prev => ({ ...prev, birthDate: nextDate }));
                      setUserQuotaDraft((prev) => {
                        const nextDraft: Record<string, EmployeeAnnualLeaveQuota> = { ...prev };
                        leaveQuotaYearOptions.forEach((yr) => {
                          const cur = nextDraft[yr] || { ...DEFAULT_ANNUAL_LEAVE_QUOTA };
                          const prevPassed = cur.birthDate ? isBirthdayPassedInYear(cur.birthDate, yr) : false;
                          const nextPassed = nextDate ? isBirthdayPassedInYear(nextDate, yr) : false;
                          nextDraft[yr] = {
                            ...cur,
                            birthDate: nextDate || undefined,
                            birthday: nextPassed
                              ? 0
                              : prevPassed && !nextPassed && cur.birthday === 0
                                ? DEFAULT_ANNUAL_LEAVE_QUOTA.birthday
                                : cur.birthday,
                          };
                        });
                        return nextDraft;
                      });
                    }}
                  />
                  {formData.birthDate && isBirthdayPassedInYear(formData.birthDate, currentCalendarYear) && (
                    <p className="text-[10px] md:text-[11px] text-amber-600 font-medium mt-1">
                      เลยวันเกิดปี {currentCalendarYear} แล้ว — สิทธิ์ลาพักประจำวันเกิดจะถูกปรับเป็น 0 อัตโนมัติ
                    </p>
                  )}
                </div>
                {!editingUser && (
                  <div className="md:col-span-2">
                    <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">Password</label>
                    <input
                      type="text"
                      required
                      className="w-full h-[38px] md:h-[32px] px-3 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88] focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white transition-all"
                      value={formData.password}
                      onChange={(e) => {
                        setIsUserFormDirty(true);
                        setFormData(prev => ({ ...prev, password: e.target.value }));
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2 — สิทธิ์การเข้าถึง (Permissions) */}
          {activeModalTab === 'permissions' && (
            <div className="space-y-4">
              {/* Quick Preset Buttons */}
              <div className="p-3 bg-[#F0F5F4] rounded-xl border border-[#D4E4E3] space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">เลือกทั้งหมด:</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handlePresetAll('read')}
                      className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 h-[32px] md:h-[28px] hover:bg-[#E8F3F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Read ทั้งหมด
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePresetAll('edit')}
                      className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 h-[32px] md:h-[28px] hover:bg-[#E8F3F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Edit ทั้งหมด
                    </button>
                    <button
                      type="button"
                      onClick={handlePresetReset}
                      className="bg-white border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 h-[32px] md:h-[28px] hover:bg-[#E8F3F2] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-[#D4E4E3]/60">
                  <button
                    type="button"
                    onClick={handlePresetBarFull}
                    className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 h-[32px] md:h-[28px] hover:bg-[#E8F3F2] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    🍹 บาร์ Full
                  </button>
                  <button
                    type="button"
                    onClick={handlePresetKitchenFull}
                    className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 h-[32px] md:h-[28px] hover:bg-[#E8F3F2] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    🍳 ครัว Full
                  </button>
                  <button
                    type="button"
                    onClick={handlePresetBarOnly}
                    className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 h-[32px] md:h-[28px] hover:bg-[#E8F3F2] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    บาร์ Only
                  </button>
                  <button
                    type="button"
                    onClick={handlePresetKitchenOnly}
                    className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 h-[32px] md:h-[28px] hover:bg-[#E8F3F2] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    ครัว Only
                  </button>
                </div>
              </div>

              {/* Permission List Container */}
              <div className="max-h-[70vh] overflow-y-auto p-1 space-y-3.5 rounded-xl scrollbar-thin">
                {PERMISSION_GROUPS.map((group) => (
                  <div key={group.id} className="bg-white rounded-xl border border-[#D4E4E3] overflow-hidden shadow-2xs">
                    <div className="bg-[#F0F5F4] px-3.5 py-1.5 text-[10px] md:text-[11px] font-bold text-[#5A8A88] uppercase tracking-[0.08em] border-b border-[#D4E4E3]">
                      {group.name}
                    </div>
                    <div className="divide-y divide-[#F0F5F4]">
                      {group.items.map((item) => {
                        const rawVal = formData.permissions?.[item.key];
                        const currentVal: PagePermission = (rawVal === 'edit' || rawVal === 'Edit') ? 'edit' : (rawVal === 'read' || rawVal === 'Read' || rawVal === 'Review') ? 'read' : 'hidden';
                        return (
                          <div 
                            key={item.key} 
                            className={`flex flex-col sm:flex-row sm:items-center justify-between py-2.5 sm:py-2 min-h-[40px] hover:bg-[#FAFDFD] transition-colors gap-2 ${
                              item.isSubItem
                                ? 'pl-6 sm:pl-8 pr-3.5 bg-[#FAFDFD] border-l-[3px] border-l-[#5A8A88]/45'
                                : 'px-3.5'
                            }`}
                          >
                            <div
                              className={`flex items-center gap-2 font-medium text-[#2D4A49] ${
                                item.isSubItem ? 'text-[10px] md:text-[11px]' : 'text-[11px] md:text-[12px]'
                              }`}
                            >
                              {item.isSubItem && (
                                <span className="text-[10px] md:text-[11px] font-bold text-[#5A8A88] shrink-0" aria-hidden="true">
                                  ↳
                                </span>
                              )}
                              <span className="text-[13px] shrink-0">{item.icon}</span>
                              <span>{item.name}</span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0 self-end sm:self-auto">
                              {/* READ button */}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsUserFormDirty(true);
                                  setFormData(prev => ({
                                    ...prev,
                                    permissions: { ...prev.permissions, [item.key]: 'read' }
                                  }));
                                }}
                                className={`text-[10px] md:text-[11px] rounded-[6px] px-2.5 h-[32px] md:h-[28px] transition-all cursor-pointer whitespace-nowrap ${
                                  currentVal === 'read'
                                    ? 'bg-[#E8F3F2] border border-[#5A8A88] text-[#5A8A88] font-bold shadow-2xs'
                                    : 'bg-white border border-[#D4E4E3] text-[#6B8F8E] font-medium hover:bg-[#F0F5F4]'
                                }`}
                              >
                                Read
                              </button>
                              {/* EDIT button */}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsUserFormDirty(true);
                                  setFormData(prev => ({
                                    ...prev,
                                    permissions: { ...prev.permissions, [item.key]: 'edit' }
                                  }));
                                }}
                                className={`text-[10px] md:text-[11px] rounded-[6px] px-2.5 h-[32px] md:h-[28px] transition-all cursor-pointer whitespace-nowrap ${
                                  currentVal === 'edit'
                                    ? 'bg-[#5A8A88] border border-[#5A8A88] text-white font-bold shadow-2xs'
                                    : 'bg-white border border-[#D4E4E3] text-[#6B8F8E] font-medium hover:bg-[#F0F5F4]'
                                }`}
                              >
                                Edit
                              </button>
                              {/* HIDDEN button */}
                              <button
                                type="button"
                                onClick={() => {
                                  setIsUserFormDirty(true);
                                  setFormData(prev => ({
                                    ...prev,
                                    permissions: { ...prev.permissions, [item.key]: 'hidden' }
                                  }));
                                }}
                                className={`text-[10px] md:text-[11px] rounded-[6px] px-2.5 h-[32px] md:h-[28px] transition-all cursor-pointer whitespace-nowrap ${
                                  currentVal === 'hidden'
                                    ? 'bg-[#2D4A49] border border-[#2D4A49] text-white font-bold shadow-2xs'
                                    : 'bg-white border border-[#D4E4E3] text-[#6B8F8E] font-medium hover:bg-[#F0F5F4]'
                                }`}
                              >
                                Hidden
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {/* Extra item for Group 6 (Admin): กำหนดช่วงวันที่ยอดขายเอง */}
                      {group.id === 'admin' && (
                        <div className="flex items-center justify-between px-3.5 py-2 min-h-[40px] hover:bg-[#FAFDFD] transition-colors gap-2 bg-[#FBFDFD]">
                          <div className="flex items-center gap-2 text-[11px] md:text-[12px] font-medium text-[#2D4A49]">
                            <span className="text-[13px] shrink-0">📅</span>
                            <div>
                              <span>กำหนดช่วงวันที่ยอดขายเอง</span>
                              <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">อนุญาตให้ผู้ใช้กำหนดวันเริ่ม-สิ้นสุด ในหน้าบันทึกยอดขายประจำวัน</p>
                            </div>
                          </div>
                          <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input 
                              type="checkbox" 
                              checked={!!formData.permissions.canEditDateRange}
                              onChange={(e) => {
                                setIsUserFormDirty(true);
                                setFormData(prev => ({ 
                                  ...prev, 
                                  permissions: { 
                                    ...prev.permissions, 
                                    canEditDateRange: e.target.checked 
                                  } 
                                }));
                              }}
                              className="sr-only peer"
                            />
                            <div className="w-10 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#5A8A88]"></div>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3 — วันลาประจำปี (Annual Leave Quotas) */}
          {activeModalTab === 'leaveQuota' && (
            <div className="space-y-4">
              <div className="p-3.5 bg-[#F0F5F4] rounded-xl border border-[#D4E4E3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                    <Calendar size={14} className="text-[#5A8A88]" />
                    <span>กำหนดสิทธิ์วันลาประจำปีของ {formData.name || 'พนักงาน'}</span>
                  </h4>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                    ข้อมูลนี้จะถูกนำไปใช้ประมวลผลสิทธิ์วันลาคงเหลือในหน้า Leave Dashboard และ Personnel Leave
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">เลือกปี:</label>
                  <select
                    value={userQuotaYear}
                    onChange={(e) => setUserQuotaYear(e.target.value)}
                    className="h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#2D4A49] outline-none focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20 cursor-pointer tabular-nums"
                  >
                    {leaveQuotaYearOptions.map((yr) => (
                      <option key={yr} value={yr}>
                        ปี {yr} (พ.ศ. {parseInt(yr, 10) + 543})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(() => {
                const activeQ =
                  userQuotaDraft[userQuotaYear] ||
                  (editingUser
                    ? getEmployeeQuotaForYear(annualLeaveQuotas, userQuotaYear, {
                        id: editingUser.id,
                        name: editingUser.name,
                        branch: editingUser.branch,
                      })
                    : { ...DEFAULT_ANNUAL_LEAVE_QUOTA });

                const updateUserQuotaField = (
                  field: 'vacation' | 'birthday' | 'personal' | 'sick',
                  val: string
                ) => {
                  const num = val === '' ? 0 : Math.max(0, Number(val));
                  const safeNum = Number.isFinite(num) ? num : 0;
                  setIsUserFormDirty(true);
                  setIsUserQuotaDirty(true);
                  setUserQuotaDraft((prev) => ({
                    ...prev,
                    [userQuotaYear]: {
                      ...(prev[userQuotaYear] || activeQ),
                      [field]: safeNum,
                    },
                  }));
                };

                const effectiveTabBirthDate = formData.birthDate || activeQ.birthDate || '';
                const isTabBirthdayPassed = Boolean(
                  effectiveTabBirthDate && isBirthdayPassedInYear(effectiveTabBirthDate, userQuotaYear)
                );

                return (
                  <div className="space-y-3">
                    {/* Birthday + Ignore Controls inside Tab 3 */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl border border-[#D4E4E3] bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] block">
                            🎂 วันเกิดพนักงาน (วันที่ / เดือน)
                          </span>
                          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block mt-0.5">
                            {isTabBirthdayPassed
                              ? `เลยวันเกิดปี ${userQuotaYear} แล้ว (วันลาวันเกิด = 0)`
                              : 'หากเลยวันเกิดแล้ว ระบบจะปรับวันลาวันเกิดเป็น 0 อัตโนมัติ'}
                          </span>
                        </div>
                        <BirthDayMonthPicker
                          value={effectiveTabBirthDate}
                          onChange={(nextDate) => {
                            setIsUserFormDirty(true);
                            setIsUserQuotaDirty(true);
                            setFormData(prev => ({ ...prev, birthDate: nextDate }));
                            setUserQuotaDraft((prev) => {
                              const nextDraft: Record<string, EmployeeAnnualLeaveQuota> = { ...prev };
                              leaveQuotaYearOptions.forEach((yr) => {
                                const cur = nextDraft[yr] || activeQ;
                                const prevPassed = cur.birthDate ? isBirthdayPassedInYear(cur.birthDate, yr) : false;
                                const nextPassed = nextDate ? isBirthdayPassedInYear(nextDate, yr) : false;
                                nextDraft[yr] = {
                                  ...cur,
                                  birthDate: nextDate || undefined,
                                  birthday: nextPassed
                                    ? 0
                                    : prevPassed && !nextPassed && cur.birthday === 0
                                      ? DEFAULT_ANNUAL_LEAVE_QUOTA.birthday
                                      : cur.birthday,
                                };
                              });
                              return nextDraft;
                            });
                          }}
                        />
                      </div>

                      <div className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        activeQ.ignored
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-white border-[#D4E4E3]'
                      }`}>
                        <div>
                          <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                            <EyeOff size={13} className={activeQ.ignored ? 'text-amber-600' : 'text-[#5A8A88]'} />
                            <span>ไม่ติดตามวันลา (Ignore)</span>
                          </span>
                          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block mt-0.5">
                            ซ่อนจาก Leave Dashboard และ Personnel Leave
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsUserFormDirty(true);
                            setIsUserQuotaDirty(true);
                            setUserQuotaDraft((prev) => ({
                              ...prev,
                              [userQuotaYear]: {
                                ...(prev[userQuotaYear] || activeQ),
                                ignored: !activeQ.ignored,
                              },
                            }));
                          }}
                          className={`min-h-[34px] md:min-h-0 md:h-[30px] px-3 rounded-[8px] text-[10px] md:text-[11px] font-bold border transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
                            activeQ.ignored
                              ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-2xs'
                              : 'bg-[#F8FCFC] hover:bg-amber-50 text-[#6B8F8E] hover:text-amber-700 border-[#D4E4E3] hover:border-amber-200'
                          }`}
                        >
                          <EyeOff size={12} />
                          <span>{activeQ.ignored ? 'Ignored' : 'Ignore'}</span>
                        </button>
                      </div>
                    </div>

                    <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${activeQ.ignored ? 'opacity-50' : ''}`}>
                      <div className="p-3.5 bg-white rounded-xl border border-[#D4E4E3] flex items-center justify-between gap-3">
                        <div>
                          <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] block">🏖️ ลาพักร้อน (Vacation Leave)</span>
                          <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">จำนวนวันลาพักร้อนต่อปี</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={365}
                            step="0.5"
                            disabled={!!activeQ.ignored}
                            value={activeQ.vacation}
                            onChange={(e) => updateUserQuotaField('vacation', e.target.value)}
                            className="w-20 h-[34px] md:h-[30px] px-2 border border-[#D4E4E3] rounded-[7px] text-center text-[10px] md:text-[11px] font-bold text-emerald-700 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] disabled:cursor-not-allowed tabular-nums"
                          />
                          <span className="text-[10px] md:text-[11px] text-slate-500 font-medium">วัน</span>
                        </div>
                      </div>

                      <div className="p-3.5 bg-white rounded-xl border border-[#D4E4E3] flex items-center justify-between gap-3">
                        <div>
                          <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] block">🎂 ลาพักประจำวันเกิด (Birthday Leave)</span>
                          <span className={`text-[10px] md:text-[11px] ${isTabBirthdayPassed ? 'text-amber-600 font-semibold' : 'text-[#6B8F8E]'}`}>
                            {isTabBirthdayPassed ? 'เลยวันเกิดแล้ว (ปรับเป็น 0 อัตโนมัติ)' : 'จำนวนวันลาวันเกิดต่อปี'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={365}
                            step="0.5"
                            disabled={!!activeQ.ignored || isTabBirthdayPassed}
                            value={isTabBirthdayPassed ? 0 : activeQ.birthday}
                            onChange={(e) => updateUserQuotaField('birthday', e.target.value)}
                            className="w-20 h-[34px] md:h-[30px] px-2 border border-[#D4E4E3] rounded-[7px] text-center text-[10px] md:text-[11px] font-bold text-amber-600 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] disabled:opacity-50 disabled:bg-slate-100 disabled:cursor-not-allowed tabular-nums"
                          />
                          <span className="text-[10px] md:text-[11px] text-slate-500 font-medium">วัน</span>
                        </div>
                      </div>

                      <div className="p-3.5 bg-white rounded-xl border border-[#D4E4E3] flex items-center justify-between gap-3">
                        <div>
                          <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] block">💼 ลากิจ (Personal Leave)</span>
                          <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">จำนวนวันลากิจต่อปี</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={365}
                            step="0.5"
                            disabled={!!activeQ.ignored}
                            value={activeQ.personal}
                            onChange={(e) => updateUserQuotaField('personal', e.target.value)}
                            className="w-20 h-[34px] md:h-[30px] px-2 border border-[#D4E4E3] rounded-[7px] text-center text-[10px] md:text-[11px] font-bold text-purple-700 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] disabled:cursor-not-allowed tabular-nums"
                          />
                          <span className="text-[10px] md:text-[11px] text-slate-500 font-medium">วัน</span>
                        </div>
                      </div>

                      <div className="p-3.5 bg-white rounded-xl border border-[#D4E4E3] flex items-center justify-between gap-3">
                        <div>
                          <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] block">🤒 ลาป่วย (Sick Leave)</span>
                          <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">จำนวนวันลาป่วยต่อปี</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            max={365}
                            step="0.5"
                            disabled={!!activeQ.ignored}
                            value={activeQ.sick}
                            onChange={(e) => updateUserQuotaField('sick', e.target.value)}
                            className="w-20 h-[34px] md:h-[30px] px-2 border border-[#D4E4E3] rounded-[7px] text-center text-[10px] md:text-[11px] font-bold text-rose-600 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] disabled:cursor-not-allowed tabular-nums"
                          />
                          <span className="text-[10px] md:text-[11px] text-slate-500 font-medium">วัน</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Sticky Bottom Actions */}
          <div className="sticky bottom-0 bg-white/95 backdrop-blur-xs pt-3 mt-4 border-t border-[#D4E4E3] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 z-10">
            <div className="flex-1 min-h-[20px]">
              {userSaveStatus && (
                <div className={`text-[10px] md:text-[11px] font-medium flex items-center gap-1.5 animate-in fade-in duration-200 ${
                  userSaveStatus.type === 'success' ? 'text-emerald-700' : 'text-amber-700'
                }`}>
                  {userSaveStatus.type === 'success' ? (
                    <CheckCircle2 size={13} className="text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle size={13} className="text-amber-600 shrink-0" />
                  )}
                  <span className="truncate">{userSaveStatus.message}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 shrink-0">
              <button 
                type="button" 
                disabled={isSavingUser}
                onClick={() => {
                  setIsFormOpen(false);
                  setIsUserFormDirty(false);
                  setUserSaveStatus(null);
                }} 
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <button 
                type="submit" 
                disabled={isSavingUser}
                className={`flex items-center justify-center gap-1.5 text-white text-[12px] md:text-[11px] font-[600] rounded-[8px] px-3.5 min-h-[44px] md:min-h-0 md:h-[32px] min-w-[160px] transition-all shadow-xs cursor-pointer disabled:opacity-50 ${
                  isSavingUser
                    ? 'bg-[#2D4A49] cursor-wait opacity-50'
                    : justSavedUser
                      ? 'bg-emerald-600 hover:bg-emerald-700 ring-2 ring-emerald-400/50'
                      : isUserFormDirty
                        ? 'bg-[#1E3A39] hover:bg-[#162D2C] ring-2 ring-amber-400/70'
                        : 'bg-[#2D4A49] hover:bg-[#203635]'
                }`}
              >
                {isSavingUser ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>กำลังบันทึก...</span>
                  </>
                ) : justSavedUser ? (
                  <>
                    <CheckCircle2 size={13} className="text-white" />
                    <span>บันทึกสำเร็จ</span>
                  </>
                ) : (
                  <>
                    <Save size={13} />
                    <span>บันทึกสิทธิ์การเข้าถึง</span>
                    {isUserFormDirty && (
                      <span 
                        className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse ml-0.5" 
                        title="มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก" 
                      />
                    )}
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          USER LIST SECTION
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div>
        {/* Section header row with Branch Selector Tabs */}
        <div className="flex items-center justify-between mb-3 px-1 flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Users size={16} className="text-[#5A8A88]" />
            <h3 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">
              รายชื่อผู้ใช้งาน
            </h3>

            {/* Interactive Branch Filter Tabs */}
            <div className="flex items-center gap-1 bg-[#E8F3F2] p-1 rounded-[8px] border border-[#D4E4E3] ml-1">
              <button
                type="button"
                onClick={() => setSelectedBranchFilter('Rayong')}
                className={`min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[6px] text-[10px] md:text-[11px] font-bold transition-all cursor-pointer ${
                  selectedBranchFilter === 'Rayong'
                    ? 'bg-[#2D4A49] text-white shadow-2xs'
                    : 'text-[#5A8A88] hover:bg-[#D4E4E3]/50'
                }`}
              >
                สาขา ระยอง
              </button>
              <button
                type="button"
                onClick={() => setSelectedBranchFilter('Bangkok')}
                className={`min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[6px] text-[10px] md:text-[11px] font-bold transition-all cursor-pointer ${
                  selectedBranchFilter === 'Bangkok'
                    ? 'bg-[#2D4A49] text-white shadow-2xs'
                    : 'text-[#5A8A88] hover:bg-[#D4E4E3]/50'
                }`}
              >
                สาขา Bangkok
              </button>
              <button
                type="button"
                onClick={() => setSelectedBranchFilter('ALL')}
                className={`min-h-[34px] md:min-h-0 px-2.5 py-1 rounded-[6px] text-[10px] md:text-[11px] font-bold transition-all cursor-pointer ${
                  selectedBranchFilter === 'ALL'
                    ? 'bg-[#2D4A49] text-white shadow-2xs'
                    : 'text-[#5A8A88] hover:bg-[#D4E4E3]/50'
                }`}
              >
                ทั้งหมด
              </button>
            </div>
          </div>

          <span className="bg-[#E8F3F2] text-[#5A8A88] text-[10px] md:text-[11px] font-semibold px-2 py-0.5 rounded-md border border-[#D4E4E3] tabular-nums">
            {users.length} ผู้ใช้งาน {selectedBranchFilter !== 'ALL' ? `(สาขา ${selectedBranchFilter === 'Rayong' ? 'ระยอง' : selectedBranchFilter})` : '(ทุกสาขา)'}
          </span>
        </div>

        {/* User cards grid matching image_fc94ed14.png */}
        <div>
          {isLoading ? (
            <div className="text-center py-12 text-[10px] md:text-[11px] text-[#6B8F8E] bg-white rounded-2xl border border-[#D4E4E3] animate-pulse">
              กำลังโหลดข้อมูล...
            </div>
          ) : users.length === 0 ? (
            <div className="text-center py-12 text-[10px] md:text-[11px] text-[#6B8F8E] bg-white rounded-2xl border border-[#D4E4E3] border-dashed">
              ยังไม่มีข้อมูลผู้ใช้งาน
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-4 gap-3 sm:gap-3.5">
              {sortedUsers.map((user, idx) => (
                <div 
                  key={user.id} 
                  className="bg-white rounded-xl sm:rounded-2xl border border-[#D4E4E3] p-3.5 sm:p-4 flex flex-col items-center text-center shadow-[0_2px_8px_rgba(90,138,136,0.06)] hover:shadow-[0_6px_18px_rgba(90,138,136,0.12)] hover:border-[#B8D4D2] transition-all duration-200 group relative"
                >
                  {/* Top: Circular Member Photo Avatar */}
                  <div className="relative mb-2.5 shrink-0">
                    <div 
                      className={`w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden border-2 sm:border-3 border-white shadow-[0_3px_12px_rgba(45,74,73,0.14)] flex items-center justify-center transition-transform duration-200 ${effectiveReadOnly ? '' : 'group-hover:scale-105 cursor-pointer'}`}
                      style={{
                        background: (user.avatar || user.image) ? '#F0F5F4' : getAvatarGradient(user.name, idx)
                      }}
                      onClick={() => { if (!effectiveReadOnly) openEditForm(user); }}
                      title={effectiveReadOnly ? user.name : `คลิกเพื่อแก้ไขโปรไฟล์ ${user.name}`}
                    >
                      {user.avatar || user.image ? (
                        <img 
                          src={user.avatar || user.image} 
                          alt={user.name} 
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-xl sm:text-2xl font-extrabold text-white tracking-wider uppercase drop-shadow-md select-none font-sans">
                          {user.name ? user.name.charAt(0) : 'U'}
                        </span>
                      )}
                    </div>

                    {/* Active Status Dot */}
                    <span 
                      className="absolute bottom-0 right-0 w-3 h-3 bg-[#22C55E] border-2 border-white rounded-full z-10 shadow-2xs" 
                      title="Active Member (Online)"
                    />
                  </div>

                  {/* 1. Account Name */}
                  <h4 className="font-extrabold text-[12px] md:text-[13px] text-[#2D4A49] leading-tight tracking-tight mb-0.5 truncate max-w-full">
                    {user.name}
                  </h4>

                  {user.branch && (
                    <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-[#E8F3F2] px-1.5 py-0.5 rounded border border-[#D4E4E3] mb-1.5 whitespace-nowrap">
                      📍 สาขา {user.branch === 'Rayong' ? 'ระยอง' : user.branch}
                    </span>
                  )}

                  {/* 2. Position / Role & Employment Status */}
                  <div className="flex items-center justify-center gap-1 flex-wrap mb-1.5">
                    {renderRoleBadge(user.role)}
                    {renderEmploymentStatusBadge(user.employmentStatus || user.employment_status)}
                  </div>

                  {/* Start Date & Tenure */}
                  {(() => {
                    const startDateStr = normalizeStartDate(user.startDate || user.start_date);
                    if (!startDateStr) return null;
                    const tenureText = calcTenureSummary(startDateStr);
                    return (
                      <div className="mb-2 space-y-0.5 tabular-nums">
                        <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] font-medium leading-tight">
                          เริ่มงาน: {formatStartDateDisplay(startDateStr)}
                        </div>
                        {tenureText && (
                          <div className="text-[9.5px] md:text-[10.5px] text-[#5A8A88] font-semibold leading-tight">
                            {tenureText}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* 3. Action Buttons (view password, change password, edit, delete) */}
                  {!effectiveReadOnly && (
                  <div className="w-full pt-2 border-t border-[#E2EAE9] mt-auto space-y-1.5">
                    {/* Revealed Current Password Box */}
                    {revealedPasswordIds[user.id] && (
                      <div className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-md bg-[#E8F3F2] border border-[#D4E4E3] text-[#2D4A49] animate-in fade-in duration-150">
                        <div className="min-w-0 flex-1 text-left">
                          <span className="block text-[9.5px] md:text-[10.5px] text-[#5A8A88] font-medium leading-none mb-0.5">รหัสผ่านปัจจุบัน</span>
                          <span className="block text-[11px] md:text-[12px] font-bold truncate select-all" title={user.password || ''}>
                            {user.password ? user.password : <span className="text-[#6B8F8E] font-normal italic">ไม่มีข้อมูล</span>}
                          </span>
                        </div>
                        {user.password && (
                          <button
                            type="button"
                            onClick={() => {
                              if (navigator?.clipboard?.writeText) {
                                navigator.clipboard.writeText(user.password || '').catch(() => {});
                              }
                              setCopiedPasswordUserId(user.id);
                              setTimeout(() => {
                                setCopiedPasswordUserId(prev => (prev === user.id ? null : prev));
                              }, 1500);
                            }}
                            className="p-1 text-[#5A8A88] hover:text-[#2D4A49] hover:bg-white rounded transition-colors cursor-pointer shrink-0"
                            title="คัดลอกรหัสผ่าน"
                          >
                            {copiedPasswordUserId === user.id ? (
                              <Check size={12} className="text-emerald-600" />
                            ) : (
                              <Copy size={12} />
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    {isChangingPassword === user.id ? (
                      <form onSubmit={(e) => handleSavePassword(e, user.id)} className="flex flex-col gap-1.5 w-full animate-in fade-in zoom-in-95 duration-150">
                        <input
                          type="text"
                          placeholder="รหัสผ่านใหม่"
                          required
                          autoFocus
                          className="w-full h-[32px] md:h-[28px] px-2 border border-[#D4E4E3] rounded-md focus:ring-2 focus:ring-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white text-center"
                          value={passwordForm.password}
                          onChange={(e) => setPasswordForm({ password: e.target.value })}
                        />
                        <div className="flex items-center justify-center gap-1">
                          <button 
                            type="submit" 
                            className="flex-1 h-[32px] md:h-[28px] bg-[#5A8A88] hover:bg-[#4d7775] text-white rounded-md transition-colors cursor-pointer text-[10px] md:text-[11px] font-bold flex items-center justify-center gap-1"
                          >
                            <Save size={11} />
                            <span>บันทึก</span>
                          </button>
                          <button 
                            type="button" 
                            onClick={() => setIsChangingPassword(null)} 
                            title="ปิด"
                            aria-label="ปิด"
                            className="px-2 h-[32px] md:h-[28px] text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] rounded-md transition-colors cursor-pointer text-[10px] md:text-[11px]" 
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-center justify-center gap-1 bg-[#F0F5F4]/70 p-1 rounded-lg border border-[#D4E4E3]/70">
                        {/* View Current Password Eye Button */}
                        <button
                          type="button"
                          onClick={() => setRevealedPasswordIds(prev => ({ ...prev, [user.id]: !prev[user.id] }))}
                          className={`p-1.5 rounded-md transition-all cursor-pointer flex items-center justify-center ${
                            revealedPasswordIds[user.id]
                              ? 'bg-white text-[#2D4A49] shadow-2xs'
                              : 'text-[#5A8A88] hover:bg-white hover:text-[#2D4A49] hover:shadow-2xs'
                          }`}
                          title={revealedPasswordIds[user.id] ? 'ซ่อนรหัสผ่านปัจจุบัน' : 'ดูรหัสผ่านปัจจุบัน'}
                        >
                          {revealedPasswordIds[user.id] ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>

                        {/* Password Key Button */}
                        <button 
                          onClick={() => setIsChangingPassword(user.id)}
                          className="p-1.5 text-[#5A8A88] hover:bg-white hover:text-[#2D4A49] hover:shadow-2xs rounded-md transition-all cursor-pointer flex items-center justify-center" 
                          title="แก้ไขรหัสผ่าน"
                        >
                          <Key size={13} />
                        </button>

                        {/* Edit Pencil Button */}
                        <button 
                          onClick={() => openEditForm(user)}
                          className="p-1.5 text-[#5A8A88] hover:bg-white hover:text-[#2D4A49] hover:shadow-2xs rounded-md transition-all cursor-pointer flex items-center justify-center" 
                          title="แก้ไขข้อมูลและสิทธิ์"
                        >
                          <Pencil size={13} />
                        </button>

                        {/* Delete Trash Button */}
                        <button 
                          onClick={() => handleDeleteUser(user.id, user.name)}
                          className="p-1.5 text-[#EF4444] hover:bg-rose-50 hover:text-rose-600 rounded-md transition-all disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-not-allowed flex items-center justify-center" 
                          title="ลบผู้ใช้งาน"
                          disabled={user.name === 'Admin'}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          DISCORD INTEGRATION CARD
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white rounded-2xl shadow-[0_2px_8px_rgba(90,138,136,0.08)] border border-[#D4E4E3] overflow-hidden mt-6">
        <div className="p-4 sm:p-5 text-white bg-gradient-to-br from-[#2D4A49] to-[#3D6B69]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-white/15 border border-white/20 rounded-xl flex items-center justify-center text-[#E8F3F2]">
              <Bell size={18} />
            </div>
            <div>
              <h3 className="text-[14px] md:text-[15px] font-bold text-white leading-snug">Discord Webhook Integration Settings</h3>
              <p className="text-white/75 text-[10px] md:text-[11px] max-w-2xl mt-0.5 leading-relaxed">
                ตั้งค่าระบบการแจ้งเตือนรายงานจากทุกเครื่องมือบน Top Navigation Bar และ Sub-app (ProdCalc, Hello, Crenn, Leave Portal, SOP) ไปยังเซิร์ฟเวอร์ Discord
              </p>
            </div>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-3.5">
              <div>
                <label className="text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1 flex items-center justify-between">
                  <span>Discord Webhook URL</span>
                  <a 
                    href="https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="text-[#5A8A88] hover:text-[#2D4A49] font-medium text-[10px] md:text-[11px] underline"
                  >
                    วิธีการสร้าง Webhook ↗
                  </a>
                </label>
                <input
                  type="password"
                  disabled={effectiveReadOnly}
                  placeholder="กรอก Discord Webhook URL (https://discord.com/api/webhooks/...)"
                  className="w-full h-[38px] md:h-[32px] px-3 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88] focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white disabled:bg-[#F0F5F4] disabled:cursor-not-allowed"
                  value={discordSettings.webhookUrl}
                  onChange={(e) => setDiscordSettings({ ...discordSettings, webhookUrl: e.target.value })}
                />
              </div>

              {/* Toggle Enable Notification Systems */}
              <div className="flex items-center justify-between p-3 bg-[#F0F5F4] rounded-xl border border-[#D4E4E3]">
                <div>
                  <h4 className="font-bold text-[11px] md:text-[12px] text-[#2D4A49]">เปิดใช้งาน Discord Notify</h4>
                  <p className="text-[#6B8F8E] text-[10px] md:text-[11px] mt-0.5">เปิดหรือปิดการแจ้งเตือนทั้งหมดของแอปพลิเคชัน</p>
                </div>
                <label className={`relative inline-flex items-center ${effectiveReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                  <input 
                    type="checkbox" 
                    disabled={effectiveReadOnly}
                    className="sr-only peer"
                    checked={discordSettings.enabled}
                    onChange={(e) => setDiscordSettings({ ...discordSettings, enabled: e.target.checked })}
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#5A8A88]"></div>
                </label>
              </div>
            </div>

            {/* Guide Info */}
            <div className="bg-[#E8F3F2] text-[#2D4A49] p-3.5 rounded-xl border border-[#D4E4E3] text-[11px] md:text-[12px] space-y-1.5 self-start">
              <h5 className="font-bold flex items-center gap-1 text-[#2D4A49] text-[11px] md:text-[12px]">
                <AlertCircle size={13} className="text-[#5A8A88]" /> วิธีการเชื่อมต่อ Discord Webhook
              </h5>
              <ol className="list-decimal list-inside space-y-0.5 text-[#476E6C] leading-relaxed text-[10px] md:text-[11px]">
                <li>ไปที่เซิร์ฟเวอร์ Discord ของคุณ (ต้องมีสิทธิ์จัดการเซิร์ฟเวอร์)</li>
                <li>คลิกขวาที่ช่องแชต เลือก <b>แก้ไขช่อง (Edit Channel)</b></li>
                <li>ไปที่ <b>Integrations</b> แล้วคลิกที่ <b>Webhooks</b></li>
                <li>คลิก <b>สร้างเว็บฮุค (New Webhook)</b></li>
                <li>คัดลอก Webhook URL มาวางและกดบันทึก</li>
              </ol>
            </div>
          </div>

          <div className="border-t border-[#E2EAE9] pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-[11px] md:text-[12px] text-[#2D4A49] flex items-center gap-1.5">
                <Bell size={14} className="text-[#5A8A88]" />
                หัวข้อรายงานที่ต้องการส่งไป Discord แยกตามเครื่องมือและหน้าบน Top Navigation Bar (1:1 Mapping)
              </h4>
              <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-[#E8F3F2] px-2 py-0.5 rounded-[5px] border border-[#D4E4E3] tabular-nums whitespace-nowrap">
                26 รายการ (17 ระบบหลัก + 9 Sub-app)
              </span>
            </div>

            {NOTIFICATION_EVENT_GROUPS.map((group) => (
              <div key={group.groupTitle} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] tracking-tight">{group.groupTitle}</span>
                  <div className="h-[1px] flex-1 bg-[#E8F3F2]" />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {group.items.map((sub) => (
                    <label
                      key={sub.id}
                      className={`flex items-start gap-2.5 p-2.5 border border-[#D4E4E3] rounded-xl transition-colors shadow-2xs ${
                        group.isSubApp ? 'bg-[#F8FCFC]' : 'bg-white'
                      } ${
                        effectiveReadOnly
                          ? 'opacity-70 cursor-not-allowed'
                          : group.isSubApp
                            ? 'hover:bg-[#E8F3F2]/60 cursor-pointer'
                            : 'hover:bg-[#F0F5F4] cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={effectiveReadOnly}
                        className="mt-0.5 rounded text-[#5A8A88] focus:ring-[#5A8A88] w-3.5 h-3.5 cursor-pointer accent-[#5A8A88] disabled:cursor-not-allowed"
                        checked={Boolean((discordSettings as any)[sub.id])}
                        onChange={(e) => setDiscordSettings({ ...discordSettings, [sub.id]: e.target.checked })}
                      />
                      <div>
                        <h5 className="font-bold text-[#2D4A49] text-[11px] md:text-[12px]">{sub.title}</h5>
                        <p className="text-[#6B8F8E] text-[10px] md:text-[11px] mt-0.5 leading-tight">{sub.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {!effectiveReadOnly && (
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 border-t border-[#E2EAE9] pt-3.5">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleTestDiscordNotify}
                disabled={isTestingDiscord || !discordSettings.webhookUrl}
                className="flex items-center justify-center gap-1.5 h-[38px] md:h-[32px] w-full sm:w-auto border border-[#D4E4E3] hover:bg-[#F0F5F4] bg-white text-[#2D4A49] px-3 rounded-[8px] text-[10px] md:text-[11px] font-medium transition-all disabled:opacity-50 cursor-pointer shadow-2xs"
              >
                <Send size={12} className="text-[#5A8A88]" />
                <span>{isTestingDiscord ? 'กำลังส่งทดสอบ...' : 'ส่งข้อความทดสอบ'}</span>
              </button>
              
              {discordTestResult && (
                <span className={`text-[10px] md:text-[11px] font-semibold ${discordTestResult.status === 'success' ? 'text-emerald-600' : 'text-[#EF4444]'}`}>
                  {discordTestResult.message}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleSaveDiscordSettings}
              disabled={isSavingDiscord}
              className="flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-[32px] w-full sm:w-auto bg-[#2D4A49] hover:bg-[#203635] text-white px-3.5 rounded-[8px] text-[12px] md:text-[11px] font-[600] transition-all shadow-xs disabled:opacity-50 cursor-pointer"
            >
              <Save size={13} />
              <span>{isSavingDiscord ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า Discord Notify'}</span>
            </button>
          </div>
          )}
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          TELEGRAM BOT INTEGRATION CARD
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white rounded-2xl shadow-[0_2px_8px_rgba(90,138,136,0.08)] border border-[#D4E4E3] overflow-hidden mt-6">
        <div className="p-4 sm:p-5 text-white bg-gradient-to-br from-[#234B5E] to-[#2B6B84]">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 bg-white/15 border border-white/20 rounded-xl flex items-center justify-center text-[#E8F3F2] shrink-0">
                <Send size={17} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-[14px] md:text-[15px] font-bold text-white leading-snug">
                    Telegram Bot Integration Settings
                  </h3>
                  <span className="text-[9.5px] font-semibold px-2 py-0.5 rounded-[5px] bg-white/15 text-white/90 border border-white/20">
                    สาขา {branch || 'Rayong'}
                  </span>
                </div>
                <p className="text-white/80 text-[10px] md:text-[11px] max-w-2xl mt-0.5 leading-relaxed">
                  ส่งการแจ้งเตือนและภาพถ่าย (เช่น Selfie เข้า-ออกงาน) จากทุกระบบหลักและ Sub-app (ProdCalc, Hello, Crenn, Leave Portal, SOP) เข้าแชตหรือกลุ่ม Telegram
                </p>
              </div>
            </div>
            <span
              className={`text-[10px] font-semibold px-2.5 py-1 rounded-[6px] border ${
                telegramSettings.enabled
                  ? 'bg-emerald-400/20 text-emerald-100 border-emerald-300/30'
                  : 'bg-white/10 text-white/75 border-white/20'
              }`}
            >
              {telegramSettings.enabled ? 'เปิดใช้งานอยู่' : 'ปิดใช้งาน'}
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 space-y-3.5">
              {/* Bot Token Input */}
              <div>
                <label className="text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1 flex items-center justify-between gap-2">
                  <span>Telegram Bot Token (จาก @BotFather)</span>
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#2B6B84] hover:text-[#234B5E] font-medium text-[10px] md:text-[11px] underline"
                  >
                    เปิด @BotFather ↗
                  </a>
                </label>
                <div className="relative">
                  <input
                    type={showTelegramToken ? 'text' : 'password'}
                    disabled={effectiveReadOnly}
                    autoComplete="off"
                    placeholder="เช่น 1234567890:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full h-[38px] md:h-[32px] pl-3 pr-9 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#2B6B84] focus:border-[#2B6B84] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white disabled:bg-[#F0F5F4] disabled:cursor-not-allowed font-mono"
                    value={telegramSettings.botToken}
                    onChange={(e) => setTelegramSettings({ ...telegramSettings, botToken: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowTelegramToken((prev) => !prev)}
                    aria-label={showTelegramToken ? 'ซ่อน Bot Token' : 'แสดง Bot Token'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6B8F8E] hover:text-[#2D4A49] p-1 cursor-pointer"
                  >
                    {showTelegramToken ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>

              {/* Chat ID Input + Auto Detect */}
              <div>
                <label className="text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1 flex items-center justify-between gap-2">
                  <span>Telegram Chat ID (แชตส่วนตัว หรือ Group/Channel ID)</span>
                  <span className="text-[#6B8F8E] text-[9.5px] md:text-[10px]">
                    กลุ่มมักขึ้นต้นด้วยเครื่องหมายลบ เช่น -100...
                  </span>
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    disabled={effectiveReadOnly}
                    placeholder="เช่น -1001234567890 หรือ 123456789"
                    className="flex-1 h-[38px] md:h-[32px] px-3 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#2B6B84] focus:border-[#2B6B84] outline-none text-[10px] md:text-[11px] text-[#2D4A49] bg-white disabled:bg-[#F0F5F4] disabled:cursor-not-allowed font-mono"
                    value={telegramSettings.chatId}
                    onChange={(e) => setTelegramSettings({ ...telegramSettings, chatId: e.target.value })}
                  />
                  {!effectiveReadOnly && (
                    <button
                      type="button"
                      onClick={handleDetectTelegramChats}
                      disabled={isDetectingTelegramChats || !telegramSettings.botToken.trim()}
                      className="flex items-center justify-center gap-1.5 h-[38px] md:h-[32px] px-3 rounded-[8px] border border-[#2B6B84]/30 bg-[#EEF6F9] hover:bg-[#E1F0F5] text-[#234B5E] text-[10px] md:text-[11px] font-semibold transition-all disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {isDetectingTelegramChats ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Search size={13} />
                      )}
                      <span>{isDetectingTelegramChats ? 'กำลังค้นหา...' : 'ค้นหา Chat ID อัตโนมัติ'}</span>
                    </button>
                  )}
                </div>

                {telegramDetectError && (
                  <p className="mt-1.5 text-[10px] md:text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-relaxed">
                    {telegramDetectError}
                  </p>
                )}

                {detectedTelegramChats && detectedTelegramChats.length > 0 && (
                  <div className="mt-2 p-2.5 rounded-xl border border-[#C7DCE3] bg-[#F4FAFC] space-y-1.5">
                    <p className="text-[10px] font-semibold text-[#234B5E]">
                      พบแชตล่าสุดที่ Bot มองเห็น ({detectedTelegramChats.length} รายการ) — คลิกเพื่อเลือก:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {detectedTelegramChats.map((chat) => {
                        const isSelected = telegramSettings.chatId.trim() === chat.id;
                        return (
                          <button
                            key={chat.id}
                            type="button"
                            onClick={() => {
                              setTelegramSettings((prev) => ({ ...prev, chatId: chat.id }));
                              setTelegramDetectError(null);
                            }}
                            className={`text-left px-2.5 py-2 rounded-lg border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-[#2B6B84] text-white border-[#234B5E]'
                                : 'bg-white hover:bg-[#E8F3F7] text-[#2D4A49] border-[#D4E4E3]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold truncate">{chat.title}</div>
                              <div className={`text-[9.5px] font-mono truncate ${isSelected ? 'text-white/80' : 'text-[#6B8F8E]'}`}>
                                {chat.id} · {chat.type}
                              </div>
                            </div>
                            {isSelected && <Check size={14} className="shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Toggle Enable Telegram Notification */}
              <div className="flex items-center justify-between p-3 bg-[#F0F5F4] rounded-xl border border-[#D4E4E3]">
                <div>
                  <h4 className="font-bold text-[11px] md:text-[12px] text-[#2D4A49]">เปิดใช้งาน Telegram Notify</h4>
                  <p className="text-[#6B8F8E] text-[10px] md:text-[11px] mt-0.5">
                    ทำงานควบคู่กับ Discord ได้อิสระ (เปิดใช้อย่างใดอย่างหนึ่ง หรือทั้งสองช่องทางพร้อมกัน)
                  </p>
                </div>
                <label className={`relative inline-flex items-center ${effectiveReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    disabled={effectiveReadOnly}
                    className="sr-only peer"
                    checked={telegramSettings.enabled}
                    onChange={(e) => setTelegramSettings({ ...telegramSettings, enabled: e.target.checked })}
                  />
                  <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#2B6B84]"></div>
                </label>
              </div>
            </div>

            {/* Telegram Setup Guide */}
            <div className="bg-[#EEF6F9] text-[#234B5E] p-3.5 rounded-xl border border-[#C7DCE3] text-[11px] md:text-[12px] space-y-1.5 self-start">
              <h5 className="font-bold flex items-center gap-1 text-[#234B5E] text-[11px] md:text-[12px]">
                <AlertCircle size={13} className="text-[#2B6B84]" /> วิธีการเชื่อมต่อ Telegram Bot
              </h5>
              <ol className="list-decimal list-inside space-y-1 text-[#3E6374] leading-relaxed text-[10px] md:text-[11px]">
                <li>เปิด Telegram ค้นหา <b>@BotFather</b> แล้วพิมพ์ <b>/newbot</b> เพื่อสร้าง Bot ใหม่</li>
                <li>คัดลอก <b>Bot Token</b> (ตัวเลขและตัวอักษร) มาวางในช่องด้านซ้าย</li>
                <li>ดึง Bot เข้า <b>Group</b> ที่ต้องการรับแจ้งเตือน (หรือทักแชตส่วนตัวกด <b>Start</b>)</li>
                <li>ส่งข้อความอะไรก็ได้ในแชตนั้น 1 ครั้ง แล้วกดปุ่ม <b>ค้นหา Chat ID อัตโนมัติ</b></li>
                <li>กด <b>ส่งข้อความทดสอบ</b> และกด <b>บันทึกการตั้งค่า</b></li>
              </ol>
            </div>
          </div>

          <div className="border-t border-[#E2EAE9] pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-[11px] md:text-[12px] text-[#2D4A49] flex items-center gap-1.5">
                <Bell size={14} className="text-[#2B6B84]" />
                หัวข้อรายงานที่ต้องการส่งไป Telegram แยกตามเครื่องมือและหน้าบน Top Navigation Bar (1:1 Mapping)
              </h4>
              <div className="flex items-center gap-2 flex-wrap">
                {!effectiveReadOnly && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleAllTelegramEvents(true)}
                      className="text-[10px] font-semibold text-[#2B6B84] hover:text-[#234B5E] bg-[#EEF6F9] hover:bg-[#E1F0F5] px-2 py-0.5 rounded-[5px] border border-[#C7DCE3] cursor-pointer transition-colors"
                    >
                      เลือกทั้งหมด
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleAllTelegramEvents(false)}
                      className="text-[10px] font-semibold text-[#6B8F8E] hover:text-[#2D4A49] bg-[#F0F5F4] hover:bg-[#E2EAE9] px-2 py-0.5 rounded-[5px] border border-[#D4E4E3] cursor-pointer transition-colors"
                    >
                      ปิดทั้งหมด
                    </button>
                  </div>
                )}
                <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#234B5E] bg-[#EEF6F9] px-2 py-0.5 rounded-[5px] border border-[#C7DCE3] tabular-nums whitespace-nowrap">
                  26 รายการ (17 ระบบหลัก + 9 Sub-app)
                </span>
              </div>
            </div>

            {NOTIFICATION_EVENT_GROUPS.map((group) => (
              <div key={`tg-${group.groupTitle}`} className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] tracking-tight">{group.groupTitle}</span>
                  <div className="h-[1px] flex-1 bg-[#E8F3F2]" />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {group.items.map((sub) => (
                    <label
                      key={`tg-${sub.id}`}
                      className={`flex items-start gap-2.5 p-2.5 border border-[#D4E4E3] rounded-xl transition-colors shadow-2xs ${
                        group.isSubApp ? 'bg-[#F8FCFC]' : 'bg-white'
                      } ${
                        effectiveReadOnly
                          ? 'opacity-70 cursor-not-allowed'
                          : group.isSubApp
                            ? 'hover:bg-[#E8F3F2]/60 cursor-pointer'
                            : 'hover:bg-[#F0F5F4] cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={effectiveReadOnly}
                        className="mt-0.5 rounded text-[#2B6B84] focus:ring-[#2B6B84] w-3.5 h-3.5 cursor-pointer accent-[#2B6B84] disabled:cursor-not-allowed"
                        checked={Boolean(telegramSettings[sub.id])}
                        onChange={(e) => setTelegramSettings({ ...telegramSettings, [sub.id]: e.target.checked })}
                      />
                      <div>
                        <h5 className="font-bold text-[#2D4A49] text-[11px] md:text-[12px]">{sub.title}</h5>
                        <p className="text-[#6B8F8E] text-[10px] md:text-[11px] mt-0.5 leading-tight">{sub.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {!effectiveReadOnly && (
            <div className="border-t border-[#E2EAE9] pt-3.5 space-y-2.5">
              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleTestTelegramNotify}
                    disabled={isTestingTelegram || !telegramSettings.botToken.trim() || !telegramSettings.chatId.trim()}
                    className="flex items-center justify-center gap-1.5 h-[38px] md:h-[32px] w-full sm:w-auto border border-[#C7DCE3] hover:bg-[#EEF6F9] bg-white text-[#234B5E] px-3 rounded-[8px] text-[10px] md:text-[11px] font-medium transition-all disabled:opacity-50 cursor-pointer shadow-2xs"
                  >
                    <Send size={12} className="text-[#2B6B84]" />
                    <span>{isTestingTelegram ? 'กำลังส่งทดสอบ...' : 'ส่งข้อความทดสอบ'}</span>
                  </button>

                  {telegramTestResult && (
                    <span
                      className={`text-[10px] md:text-[11px] font-semibold ${
                        telegramTestResult.status === 'success' ? 'text-emerald-600' : 'text-[#EF4444]'
                      }`}
                    >
                      {telegramTestResult.message}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleSaveTelegramSettings}
                  disabled={isSavingTelegram}
                  className="flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 md:h-[32px] w-full sm:w-auto bg-[#234B5E] hover:bg-[#1B3A49] text-white px-3.5 rounded-[8px] text-[12px] md:text-[11px] font-[600] transition-all shadow-xs disabled:opacity-50 cursor-pointer"
                >
                  <Save size={13} />
                  <span>{isSavingTelegram ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า Telegram Notify'}</span>
                </button>
              </div>

              {telegramSaveStatus && (
                <div
                  className={`flex items-center gap-1.5 text-[10.5px] md:text-[11px] font-semibold px-3 py-2 rounded-lg border ${
                    telegramSaveStatus.type === 'success'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-red-50 text-[#EF4444] border-red-200'
                  }`}
                >
                  {telegramSaveStatus.type === 'success' ? (
                    <CheckCircle2 size={14} className="shrink-0" />
                  ) : (
                    <AlertCircle size={14} className="shrink-0" />
                  )}
                  <span>{telegramSaveStatus.message}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {userToDelete && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-2xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full p-5 border border-[#D4E4E3]">
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-1.5 leading-snug">ยืนยันการลบผู้ใช้งาน</h3>
            <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mb-4 leading-relaxed">
              คุณแน่ใจหรือไม่ที่จะลบผู้ใช้งาน <span className="font-bold text-[#2D4A49]">"{userToDelete.name}"</span> ออกจากระบบ?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] rounded-[8px] transition-colors cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={confirmDeleteUser}
                className="min-h-[44px] md:min-h-0 md:h-[32px] px-3.5 bg-[#EF4444] hover:bg-red-600 text-white rounded-[8px] transition-colors text-[12px] md:text-[11px] font-semibold cursor-pointer shadow-xs"
              >
                ลบผู้ใช้งาน
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Role Template Modal */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-2xs flex items-center justify-center z-50 p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col border border-[#D4E4E3] overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-[#E2EAE9]">
              <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-2 leading-snug">
                <Settings className="text-[#5A8A88] shrink-0" size={16} />
                ตั้งค่า Default ของ Authority ตามตำแหน่ง (Role Template)
              </h3>
              <button 
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                title="ปิด"
                aria-label="ปิด"
                className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>
            
            <div className="p-3.5 border-b border-[#E2EAE9] bg-[#F0F5F4] space-y-2.5">
              {/* Row 1: Role select and Global Presets */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] shrink-0">
                    เลือกตำแหน่ง (Role):
                  </label>
                  <select
                    className="h-[38px] md:h-[32px] px-2.5 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/20 focus:border-[#5A8A88] outline-none bg-white text-[10px] md:text-[11px] font-medium text-[#2D4A49] shadow-2xs cursor-pointer min-w-[140px]"
                    value={selectedTemplateRole}
                    onChange={(e) => {
                      const role = e.target.value;
                      setSelectedTemplateRole(role);
                      const cur = normalizePermissions(roleTemplates[role], role);
                      setTemplateForm(cur);
                      templateSave.setIsDirty(false);
                    }}
                  >
                    {allAvailableRoles.map(role => (
                      <option key={role} value={role}>{role}</option>
                    ))}
                  </select>

                  {/* 1. Edit Role Name Button */}
                  <button
                    type="button"
                    onClick={handleOpenRenameRole}
                    className="h-[32px] md:h-[28px] px-2.5 bg-white border border-[#D4E4E3] text-[#2D4A49] hover:bg-[#E8F3F2] rounded-[8px] text-[10px] md:text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                    title={`แก้ไขชื่อตำแหน่ง "${selectedTemplateRole}"`}
                  >
                    <Pencil size={11} className="text-[#5A8A88]" />
                    <span>แก้ไขชื่อ</span>
                  </button>

                  {/* 2. Create New Role Button */}
                  <button
                    type="button"
                    onClick={handleOpenCreateRole}
                    className="h-[32px] md:h-[28px] px-2.5 bg-[#E8F3F2] border border-[#B8D4D2] text-[#2D4A49] hover:bg-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                    title="สร้างตำแหน่งใหม่"
                  >
                    <Plus size={11} className="text-[#5A8A88]" />
                    <span>สร้างใหม่</span>
                  </button>

                  {/* 3. Delete Role Button */}
                  <button
                    type="button"
                    onClick={handleDeleteTemplateRole}
                    className="h-[32px] md:h-[28px] px-2.5 bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 rounded-[8px] text-[10px] md:text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                    title={`ลบตำแหน่ง "${selectedTemplateRole}"`}
                  >
                    <Trash2 size={11} className="text-rose-600" />
                    <span>ลบ</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">เลือกทั้งหมด:</span>
                  <button
                    type="button"
                    onClick={() => handleTemplatePresetAll('read')}
                    className="bg-white border border-[#D4E4E3] text-[#10B981] hover:text-emerald-700 text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer"
                  >
                    Read ทั้งหมด
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTemplatePresetAll('edit')}
                    className="bg-white border border-[#D4E4E3] text-[#5A8A88] hover:text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer"
                  >
                    Edit ทั้งหมด
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTemplatePresetAll('hidden')}
                    className="bg-white border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer"
                  >
                    Hidden ทั้งหมด
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const def = applyRoleDefaults(selectedTemplateRole);
                      setTemplateForm({ ...def });
                      templateSave.markDirty();
                    }}
                    className="flex items-center gap-1 bg-white border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer"
                    title="รีเซ็ตเป็นค่ามาตรฐานระบบ"
                  >
                    <RotateCcw size={11} />
                    <span>รีเซ็ตมาตรฐาน</span>
                  </button>
                </div>
              </div>

              {/* Row 1.5: Cross-Branch Authority Control Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2 bg-[#E8F3F2] rounded-lg border border-[#B8D4D2]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Globe size={13} className="text-[#5A8A88]" />
                  <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">ดึง Authority ข้ามสาขา:</span>
                  <select
                    className="h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] text-[#2D4A49] font-medium outline-none focus:border-[#5A8A88] cursor-pointer"
                    defaultValue=""
                    onChange={(e) => {
                      const sourceBranch = e.target.value;
                      if (!sourceBranch) return;
                      const found = availableBranchTemplates.find(b => b.branch === sourceBranch);
                      if (found && found.data) {
                        const normalizedBranchData = normalizeRoleTemplatesMap(found.data, false);
                        const cur = normalizePermissions(normalizedBranchData[selectedTemplateRole], selectedTemplateRole);
                        setTemplateForm(cur);
                        setRoleTemplates(prev => ({ ...prev, ...normalizedBranchData }));
                        templateSave.markDirty();
                      }
                      e.target.value = '';
                    }}
                  >
                    <option value="" disabled>-- เลือกสาขาต้นทางเพื่อดึงข้อมูล --</option>
                    {availableBranchTemplates.length > 0 ? (
                      availableBranchTemplates.map(b => (
                        <option key={b.branch} value={b.branch}>
                          สาขา: {b.branch} {b.branch === branch ? '(สาขาปัจจุบัน)' : ''}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="Rayong">สาขา: Rayong</option>
                        <option value="GLOBAL">สาขา: GLOBAL (ส่วนกลาง)</option>
                      </>
                    )}
                  </select>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <label className="flex items-center gap-1 text-[10px] md:text-[11px] font-semibold text-[#2D4A49] cursor-pointer" title="บันทึกการตั้งค่านี้ไปยังทุกสาขาพร้อมกัน">
                    <input
                      type="checkbox"
                      checked={syncAcrossAllBranches}
                      onChange={(e) => setSyncAcrossAllBranches(e.target.checked)}
                      className="w-3.5 h-3.5 rounded text-[#5A8A88] accent-[#5A8A88] cursor-pointer"
                    />
                    <span>ซิงค์ข้ามทุกสาขา (Sync All Branches)</span>
                  </label>
                  <button
                    type="button"
                    onClick={fetchRoleTemplates}
                    className="flex items-center gap-1 px-2 py-1 bg-white border border-[#B8D4D2] text-[#5A8A88] hover:text-[#2D4A49] rounded text-[10px] md:text-[11px] font-medium hover:bg-[#FAFDFD] transition-colors cursor-pointer"
                    title="รีเฟรชข้อมูล Authority จากทุกสาขา"
                  >
                    <RotateCcw size={10} />
                    <span>รีเฟรช</span>
                  </button>
                </div>
              </div>

              {/* Row 2: Quick Presets (บาร์ full, ครัว full, บาร์ only, ครัว only) */}
              <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-[#D4E4E3]/70">
                <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">ปรับสิทธิ์ด่วน:</span>
                <button
                  type="button"
                  onClick={handleTemplatePresetBarFull}
                  className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer shadow-2xs"
                >
                  🍹 บาร์ Full
                </button>
                <button
                  type="button"
                  onClick={handleTemplatePresetKitchenFull}
                  className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer shadow-2xs"
                >
                  🍳 ครัว Full
                </button>
                <button
                  type="button"
                  onClick={handleTemplatePresetBarOnly}
                  className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer shadow-2xs"
                >
                  บาร์ Only
                </button>
                <button
                  type="button"
                  onClick={handleTemplatePresetKitchenOnly}
                  className="bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[6px] px-2.5 py-1 hover:bg-[#E8F3F2] transition-colors cursor-pointer shadow-2xs"
                >
                  ครัว Only
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 scrollbar-thin" onChangeCapture={() => templateSave.markDirty()}>
              <div className="bg-white rounded-xl border border-[#D4E4E3] overflow-hidden shadow-xs">
                <div className="overflow-x-auto overscroll-x-none scrollbar-thin isolate">
                <table className="w-full text-left bg-white text-[9.5px] md:text-[10.5px]">
                  <thead>
                    <tr className="bg-[#2D4A49] border-b border-[#1E3A39] text-white text-[10px] md:text-[11px] font-semibold divide-x divide-[#3D6B69]">
                      <th className="p-2.5 w-full">ฟังก์ชันระบบ</th>
                      <th className="p-2.5 text-center w-20">Read</th>
                      <th className="p-2.5 text-center w-20">Edit</th>
                      <th className="p-2.5 text-center w-20">Hidden</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F5F4] text-[9px] md:text-[10px]">
                    {PERMISSION_GROUPS.map(group => (
                      <React.Fragment key={group.id}>
                        <tr className="bg-[#F8FAF9] border-y border-[#E2EAE9]">
                          <td colSpan={4} className="px-3 py-1 font-bold text-[9.5px] md:text-[10.5px] text-[#2D4A49] uppercase tracking-[0.05em]">
                            {group.name}
                          </td>
                        </tr>
                        {group.items.map(func => (
                          <tr
                            key={func.key}
                            className={`hover:bg-[#F4F9F8] transition-colors ${
                              func.isSubItem ? 'bg-[#FAFDFD]' : ''
                            }`}
                          >
                            <td
                              className={`py-2 pr-2 font-medium text-[#2D4A49] flex items-center gap-2 ${
                                func.isSubItem
                                  ? 'pl-8 border-l-[3px] border-l-[#5A8A88]/45 text-[9.5px] md:text-[10.5px]'
                                  : 'pl-4 text-[9.5px] md:text-[10.5px]'
                              }`}
                            >
                              {func.isSubItem && (
                                <span className="text-[9.5px] md:text-[10.5px] font-bold text-[#5A8A88] shrink-0" aria-hidden="true">
                                  ↳
                                </span>
                              )}
                              <span className="text-[11px] shrink-0">{func.icon}</span>
                              <span>{func.name}</span>
                            </td>
                            <td className="p-2 text-center">
                              <label className="inline-flex items-center justify-center cursor-pointer p-0.5">
                                <input 
                                  type="radio" 
                                  name={`tpl_perm_${func.key}`} 
                                  checked={templateForm[func.key] === 'read'}
                                  onChange={() => setTemplateForm(prev => ({ ...prev, [func.key]: 'read' }))}
                                  className="w-3.5 h-3.5 accent-[#10B981] cursor-pointer"
                                />
                              </label>
                            </td>
                            <td className="p-2 text-center">
                              <label className="inline-flex items-center justify-center cursor-pointer p-0.5">
                                <input 
                                  type="radio" 
                                  name={`tpl_perm_${func.key}`} 
                                  checked={templateForm[func.key] === 'edit'}
                                  onChange={() => setTemplateForm(prev => ({ ...prev, [func.key]: 'edit' }))}
                                  className="w-3.5 h-3.5 accent-[#5A8A88] cursor-pointer"
                                />
                              </label>
                            </td>
                            <td className="p-2 text-center">
                              <label className="inline-flex items-center justify-center cursor-pointer p-0.5">
                                <input 
                                  type="radio" 
                                  name={`tpl_perm_${func.key}`} 
                                  checked={templateForm[func.key] === 'hidden'}
                                  onChange={() => setTemplateForm(prev => ({ ...prev, [func.key]: 'hidden' }))}
                                  className="w-3.5 h-3.5 accent-[#6B8F8E] cursor-pointer"
                                />
                              </label>
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}

                    {/* Special Option: canEditDateRange */}
                    <tr className="bg-[#F8FAF9] border-t border-[#E2EAE9]">
                      <td colSpan={4} className="p-2.5">
                        <label className="flex items-center gap-2 text-[9.5px] md:text-[10.5px] font-semibold text-[#2D4A49] cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={!!templateForm.canEditDateRange}
                            onChange={(e) => setTemplateForm(prev => ({ ...prev, canEditDateRange: e.target.checked }))}
                            className="w-3.5 h-3.5 rounded text-[#5A8A88] accent-[#5A8A88] cursor-pointer"
                          />
                          <span>📅 อนุญาตให้เลือกช่วงวันที่ข้ามสัปดาห์ (Date Range)</span>
                        </label>
                      </td>
                    </tr>
                  </tbody>
                </table>
                </div>
              </div>
            </div>

            <div className="p-3.5 border-t border-[#E2EAE9] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
              <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                * สิทธิ์จะถูกบันทึกเป็นค่า Default และอัปเดตไปยังทุกบัญชีตำแหน่ง "{selectedTemplateRole}" ในระบบทันที ({users.filter(u => (u.role || '').toLowerCase().trim() === (selectedTemplateRole || '').toLowerCase().trim()).length} บัญชี)
              </span>
              <div className="flex gap-2 self-end sm:self-auto">
                <button 
                  type="button" 
                  onClick={() => setIsTemplateModalOpen(false)} 
                  className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors cursor-pointer"
                >
                  ปิด
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={templateSave.isSaving || isSavingTemplate}
                  isDirty={templateSave.isDirty}
                  justSaved={templateSave.justSaved}
                  onClick={handleSaveRoleTemplate}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Role Action Modal Overlay (Create / Rename Role) */}
      {roleActionModal.mode && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-2xs flex items-center justify-center z-[60] p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 border border-[#D4E4E3] space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2EAE9] pb-3">
              <h4 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-2 leading-snug">
                {roleActionModal.mode === 'create' ? <Plus size={16} className="text-[#5A8A88]" /> : <Pencil size={16} className="text-[#5A8A88]" />}
                <span>{roleActionModal.mode === 'create' ? 'สร้างตำแหน่งใหม่' : `แก้ไขชื่อตำแหน่ง "${roleActionModal.initialName}"`}</span>
              </h4>
              <button 
                type="button"
                onClick={() => setRoleActionModal({ mode: null, initialName: '' })}
                title="ปิด"
                aria-label="ปิด"
                className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] text-slate-400 hover:text-slate-700 hover:bg-[#E8F3F2] flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <X size={14} />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49]">
                {roleActionModal.mode === 'create' ? 'ระบุชื่อตำแหน่งใหม่:' : 'ระบุชื่อตำแหน่งใหม่ที่คุณต้องการ:'}
              </label>
              <input
                type="text"
                value={roleInputText}
                onChange={(e) => {
                  setRoleInputText(e.target.value);
                  roleActionSave.markDirty();
                }}
                placeholder="เช่น Assistant Manager, Bar Supervisor..."
                className="w-full h-[38px] md:h-[32px] px-3 border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] font-bold text-[#2D4A49] outline-none focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveRoleAction();
                  }
                }}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E2EAE9]">
              <button
                type="button"
                onClick={() => setRoleActionModal({ mode: null, initialName: '' })}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] transition-colors cursor-pointer"
              >
                ปิด
              </button>
              <SaveButton
                label="บันทึก"
                isSaving={roleActionSave.isSaving}
                isDirty={roleActionSave.isDirty}
                justSaved={roleActionSave.justSaved}
                disabled={!roleInputText.trim()}
                onClick={handleSaveRoleAction}
              />
            </div>
          </div>
        </div>
      )}

      {/* Annual Leave Quotas Settings Modal */}
      {isLeaveQuotaModalOpen && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-2xs flex items-center justify-center z-50 p-3 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col border border-[#D4E4E3] overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between p-4 border-b border-[#E2EAE9] bg-gradient-to-r from-[#2D4A49] to-[#3D6B69] text-white">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center">
                  <Calendar size={16} className="text-white" />
                </div>
                <div>
                  <h3 className="text-[14px] md:text-[15px] font-bold leading-snug">
                    ตั้งค่าจำนวนวันลาประจำปีของพนักงาน (Annual Leave Quotas)
                  </h3>
                  <p className="text-[10px] md:text-[11px] text-white/75 mt-0.5 leading-relaxed">
                    กำหนดโควต้าวันลาประจำปีแยกรายคน (ลาพักร้อน, ลาพักประจำวันเกิด, ลากิจ, ลาป่วย) เพื่อใช้ประมวลผลใน Leave Dashboard และ Personnel Leave
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLeaveQuotaModalOpen(false)}
                title="ปิด"
                aria-label="ปิด"
                className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] text-white/80 hover:text-white hover:bg-white/15 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Filter & Action Toolbar */}
            <div className="p-3.5 border-b border-[#E2EAE9] bg-[#F0F5F4] space-y-2.5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Year Filter */}
                  <div className="flex items-center gap-1.5 h-[38px] md:h-[32px] bg-white border border-[#D4E4E3] rounded-[8px] px-2.5 shadow-2xs">
                    <Calendar size={13} className="text-[#5A8A88]" />
                    <span className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">ปี:</span>
                    <select
                      value={leaveQuotaYear}
                      onChange={(e) => {
                        setLeaveQuotaYear(e.target.value);
                        setLeaveQuotaSaveStatus(null);
                      }}
                      className="text-[10px] md:text-[11px] font-medium text-[#2D4A49] bg-transparent outline-none cursor-pointer tabular-nums"
                    >
                      {leaveQuotaYearOptions.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr} (พ.ศ. {parseInt(yr, 10) + 543})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Branch Filter (Allows selecting specific branch or All branches) */}
                  <div className="flex items-center gap-1.5 h-[38px] md:h-[32px] bg-white border border-[#D4E4E3] rounded-[8px] px-2.5 shadow-2xs">
                    <span className="text-[11px]">📍</span>
                    <select
                      value={leaveQuotaBranchFilter}
                      onChange={(e) => {
                        setLeaveQuotaBranchFilter(e.target.value);
                        setLeaveQuotaSaveStatus(null);
                      }}
                      className="text-[10px] md:text-[11px] font-medium text-[#2D4A49] bg-transparent outline-none cursor-pointer"
                    >
                      <option value="ALL">ทุกสาขา (ทั้งหมด)</option>
                      {leaveQuotaBranchOptions.map((b) => (
                        <option key={b} value={b}>
                          {normalizeBranchKey(b) === 'rayong'
                            ? 'สาขา ระยอง (Rayong)'
                            : normalizeBranchKey(b) === 'bangkok'
                              ? 'สาขา กรุงเทพฯ (Bangkok)'
                              : `สาขา ${b}`}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Search Employee */}
                  <div className="relative flex-1 sm:flex-initial">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E]" />
                    <input
                      type="text"
                      value={leaveQuotaSearch}
                      onChange={(e) => setLeaveQuotaSearch(e.target.value)}
                      placeholder="ค้นหาชื่อหรือตำแหน่ง..."
                      className="h-[38px] md:h-[32px] pl-7 pr-2.5 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] text-[#2D4A49] placeholder:text-[#6B8F8E]/70 outline-none focus:border-[#5A8A88] w-full sm:w-44"
                    />
                  </div>
                </div>

                {/* Quick Utility Buttons */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleCopyQuotasFromPrevYear}
                    className="flex items-center gap-1 h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] text-[#2D4A49] hover:bg-[#E8F3F2] rounded-[8px] text-[10px] md:text-[11px] font-medium transition-colors cursor-pointer shadow-2xs"
                    title={`คัดลอกโควต้าจากปี ${parseInt(leaveQuotaYear, 10) - 1} มายังปี ${leaveQuotaYear}`}
                  >
                    <span>คัดลอกจากปี {parseInt(leaveQuotaYear, 10) - 1}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetYearQuotasToDefault}
                    className="flex items-center gap-1 h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] rounded-[8px] text-[10px] md:text-[11px] font-medium transition-colors cursor-pointer shadow-2xs"
                    title="รีเซ็ตเป็นค่ามาตรฐาน (พักร้อน 10, วันเกิด 1, กิจ 6, ป่วย 30)"
                  >
                    <RotateCcw size={11} />
                    <span>รีเซ็ตค่ามาตรฐาน</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Table Body */}
            <div className="flex-1 overflow-y-auto p-3.5 scrollbar-thin">
              {filteredQuotaUsers.length === 0 ? (
                <div className="text-center py-12 bg-[#F8FCFC] rounded-xl border border-dashed border-[#D4E4E3]">
                  <p className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">ไม่พบรายชื่อพนักงานใน{leaveQuotaBranchLabel}</p>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1">ลองล้างคำค้นหาหรือตรวจสอบรายชื่อผู้ใช้ในสาขานี้</p>
                </div>
              ) : (
                <div className="rounded-xl border border-[#D4E4E3] overflow-hidden">
                  <div className="overflow-x-auto overscroll-x-none scrollbar-thin isolate">
                  <table className="w-full min-w-[680px] table-fixed text-left border-collapse">
                    <thead>
                      <tr className="bg-[#2D4A49] border-b border-[#1E3A39] text-white text-[10px] md:text-[11px] font-semibold divide-x divide-[#3D6B69]">
                        <th className="w-[32%] px-2.5 py-2">
                          พนักงาน (Employee)
                        </th>
                        <th className="w-[13%] px-1 py-2 text-center">
                          <div className="flex flex-col items-center leading-tight">
                            <span>🏖️ ลาพักร้อน</span>
                            <span className="text-[9.5px] md:text-[10.5px] font-normal text-white/75 mt-0.5">(วัน/ปี)</span>
                          </div>
                        </th>
                        <th className="w-[16%] px-1 py-2 text-center">
                          <div className="flex flex-col items-center leading-tight">
                            <span>🎂 ลาพักประจำวันเกิด</span>
                            <span className="text-[9.5px] md:text-[10.5px] font-normal text-white/75 mt-0.5">(วัน/ปี)</span>
                          </div>
                        </th>
                        <th className="w-[12%] px-1 py-2 text-center">
                          <div className="flex flex-col items-center leading-tight">
                            <span>💼 ลากิจ</span>
                            <span className="text-[9.5px] md:text-[10.5px] font-normal text-white/75 mt-0.5">(วัน/ปี)</span>
                          </div>
                        </th>
                        <th className="w-[12%] px-1 py-2 text-center">
                          <div className="flex flex-col items-center leading-tight">
                            <span>🤒 ลาป่วย</span>
                            <span className="text-[9.5px] md:text-[10.5px] font-normal text-white/75 mt-0.5">(วัน/ปี)</span>
                          </div>
                        </th>
                        <th className="w-[15%] px-1.5 py-2 text-center">
                          <div className="flex flex-col items-center leading-tight">
                            <span>ไม่ติดตามวันลา</span>
                            <span className="text-[9.5px] md:text-[10.5px] font-normal text-white/75 mt-0.5">(Ignore)</span>
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE9] bg-white text-[9px] md:text-[10px]">
                      {filteredQuotaUsers.map((emp, idx) => {
                        const q = getEmployeeQuotaForYear(leaveQuotaDraft, leaveQuotaYear, {
                          id: emp.id,
                          name: emp.name,
                          branch: emp.branch,
                          birthDate: emp.birthDate || emp.birth_date,
                        });
                        const isIgnored = Boolean(q.ignored);
                        const empBirthDate = q.birthDate || getEmployeeBirthDate(leaveQuotaDraft, emp);
                        const isBirthdayPassed = Boolean(
                          empBirthDate && isBirthdayPassedInYear(empBirthDate, leaveQuotaYear)
                        );
                        return (
                          <tr
                            key={emp.id || `${emp.name}-${idx}`}
                            className={`transition-colors ${isIgnored ? 'bg-slate-50/90' : 'hover:bg-[#F4F9F8]'}`}
                          >
                            <td className="px-2.5 py-2">
                              <div className={`flex items-center gap-2 min-w-0 ${isIgnored ? 'opacity-65' : ''}`}>
                                <div
                                  className="w-7 h-7 rounded-full flex items-center justify-center text-white font-bold text-[9.5px] md:text-[10.5px] shrink-0 shadow-2xs"
                                  style={{ background: getAvatarGradient(emp.name, idx) }}
                                >
                                  {(emp.name || 'U').charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1 min-w-0">
                                    <span className="text-[9.5px] md:text-[10.5px] font-bold text-[#2D4A49] truncate">
                                      {emp.name}
                                    </span>
                                    {isIgnored && (
                                      <span className="text-[9.5px] md:text-[10.5px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-200 shrink-0">
                                        Ignored
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1 flex-wrap">
                                    <span className="inline-block text-[9.5px] md:text-[10.5px] font-semibold px-1.5 py-0.2 rounded bg-[#F0F5F4] text-[#5A8A88] border border-[#D4E4E3] truncate max-w-full">
                                      {emp.role}
                                    </span>
                                    <BirthDayMonthPicker
                                      compact
                                      value={empBirthDate}
                                      disabled={isIgnored}
                                      onChange={(nextDate) => handleDraftBirthDateChange(emp, nextDate)}
                                    />
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-1 py-2 text-center">
                              <input
                                type="number"
                                min={0}
                                max={365}
                                step="0.5"
                                disabled={isIgnored}
                                value={q.vacation}
                                onChange={(e) => handleDraftQuotaChange(emp, leaveQuotaYear, 'vacation', e.target.value)}
                                className="w-full max-w-[56px] h-[26px] md:h-[28px] px-1.5 border border-[#D4E4E3] rounded-[7px] text-center text-[9.5px] md:text-[10.5px] font-bold tabular-nums text-emerald-700 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20 disabled:opacity-40 disabled:bg-slate-100 disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="px-1 py-2 text-center">
                              <div className="flex flex-col items-center">
                                <input
                                  type="number"
                                  min={0}
                                  max={365}
                                  step="0.5"
                                  disabled={isIgnored || isBirthdayPassed}
                                  value={isBirthdayPassed ? 0 : q.birthday}
                                  onChange={(e) => handleDraftQuotaChange(emp, leaveQuotaYear, 'birthday', e.target.value)}
                                  title={isBirthdayPassed ? 'เลยวันเกิดประจำปีนี้แล้ว ระบบปรับเป็น 0 อัตโนมัติ' : undefined}
                                  className="w-full max-w-[56px] h-[26px] md:h-[28px] px-1.5 border border-[#D4E4E3] rounded-[7px] text-center text-[9.5px] md:text-[10.5px] font-bold tabular-nums text-amber-600 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20 disabled:opacity-45 disabled:bg-slate-100 disabled:cursor-not-allowed"
                                />
                                {!isIgnored && isBirthdayPassed && (
                                  <span className="text-[9.5px] md:text-[10.5px] text-amber-600 font-medium leading-tight mt-0.5">
                                    เลยวันเกิดแล้ว
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-1 py-2 text-center">
                              <input
                                type="number"
                                min={0}
                                max={365}
                                step="0.5"
                                disabled={isIgnored}
                                value={q.personal}
                                onChange={(e) => handleDraftQuotaChange(emp, leaveQuotaYear, 'personal', e.target.value)}
                                className="w-full max-w-[56px] h-[26px] md:h-[28px] px-1.5 border border-[#D4E4E3] rounded-[7px] text-center text-[9.5px] md:text-[10.5px] font-bold tabular-nums text-purple-700 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20 disabled:opacity-40 disabled:bg-slate-100 disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="px-1 py-2 text-center">
                              <input
                                type="number"
                                min={0}
                                max={365}
                                step="0.5"
                                disabled={isIgnored}
                                value={q.sick}
                                onChange={(e) => handleDraftQuotaChange(emp, leaveQuotaYear, 'sick', e.target.value)}
                                className="w-full max-w-[56px] h-[26px] md:h-[28px] px-1.5 border border-[#D4E4E3] rounded-[7px] text-center text-[9.5px] md:text-[10.5px] font-bold tabular-nums text-rose-600 bg-[#F8FCFC] focus:outline-none focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20 disabled:opacity-40 disabled:bg-slate-100 disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="px-1.5 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleToggleIgnoreQuota(emp, leaveQuotaYear)}
                                className={`inline-flex items-center justify-center gap-1 h-[28px] md:h-[26px] px-2 rounded-[6px] text-[9px] md:text-[10px] font-bold border transition-all cursor-pointer whitespace-nowrap ${
                                  isIgnored
                                    ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-2xs'
                                    : 'bg-white hover:bg-amber-50 text-[#6B8F8E] hover:text-amber-700 border-[#D4E4E3] hover:border-amber-200'
                                }`}
                                title={isIgnored ? 'คลิกเพื่อกลับมาติดตามวันลาของพนักงานคนนี้' : 'คลิกเพื่อ Ignore (ไม่ต้องติดตามวันลาของพนักงานคนนี้)'}
                              >
                                <EyeOff size={11} />
                                <span>{isIgnored ? 'Ignored' : 'Ignore'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 border-t border-[#E2EAE9] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
              <div className="flex-1 min-h-[20px]">
                {leaveQuotaSaveStatus ? (
                  <div
                    className={`text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 animate-in fade-in duration-200 ${
                      leaveQuotaSaveStatus.type === 'success' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {leaveQuotaSaveStatus.type === 'success' ? (
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="text-amber-600 shrink-0" />
                    )}
                    <span>{leaveQuotaSaveStatus.message}</span>
                  </div>
                ) : (
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                    แสดง {filteredQuotaUsers.length} พนักงาน • {leaveQuotaBranchLabel} • ข้อมูลประจำปี {leaveQuotaYear} (พ.ศ. {parseInt(leaveQuotaYear, 10) + 543})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => setIsLeaveQuotaModalOpen(false)}
                  className="px-3.5 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors cursor-pointer"
                >
                  ปิด
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={isSavingLeaveQuotas}
                  isDirty={isLeaveQuotasDirty}
                  justSaved={justSavedLeaveQuotas}
                  onClick={handleSaveAllLeaveQuotas}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default UserSettings;
