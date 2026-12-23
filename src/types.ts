import { canViewPage } from './utils/permissions';

export type Branch = 'Bangkok' | 'Rayong';

export interface Ingredient {
  id: string;
  name: string;
  brand?: string;
  sizePerUnit?: string;
  minStock: number;
  minOrder: number;
  supplier: string;
  unit: string;
  category: string;
  image?: string;
  department?: 'Bar' | 'Bakery' | 'Kitchen';
  branch?: Branch;
  is_active?: boolean;
  inactive_reason?: string;
  inactive_at?: string;
  // Discrete Size & Unit fields (ขนาดบรรจุแยกตาม จำนวน 1, หน่วย 1 / จำนวน 2, หน่วย 2)
  pack_qty_1?: number;
  pack_unit_1?: string;
  pack_qty_2?: number;
  pack_unit_2?: string;
  // Purchase Mode & ProdCalc Pack Conversion fields (ปลีก/เหมา และผลคำนวณเป็นหน่วยบรรจุ)
  purchase_mode?: 'retail' | 'bulk';
  purchase_unit?: string;
  bulk_pack_qty?: number;
  total_pack_qty?: number;
  total_pack_unit?: string;
  // Stock Control Unit fields (หน่วยนับของจำนวนคงเหลือขั้นต่ำ และจำนวนสั่งซื้อขั้นต่ำ)
  min_stock_unit?: string;
  min_order_unit?: string;
}

export interface DailyStock {
  in?: number;
  out?: number;
  remaining?: number;
}

export interface StockRecord {
  [date: string]: {
    [ingredientId: string]: number | DailyStock;
  };
}

export interface ReceivingRecord {
  id: string;
  date: string;
  ingredientId: string;
  supplier: string;
  quantity: number;
  expiryDate: string;
  userName?: string;
  branch?: Branch;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  userEmail: string;
  userRole: string;
  action: string;
  details: string;
  branch?: Branch;
}

export type StockCountAnomalyType = 'increase_without_in' | 'extreme_spike' | 'drop_to_zero';

export interface StockAnomalyItem {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  category: string;
  type: StockCountAnomalyType;
  severity: 'critical' | 'warning';
  enteredVal: number;
  prevVal: number | null;
  currentDayOldVal: number | null;
  stockIn: number;
  message: string;
}

export interface StockSubmitChangeItem {
  ingredientId: string;
  ingredientName: string;
  oldVal: number | string;
  newVal: number;
  unit: string;
}

export interface StockCorrectionItem {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  currentVal: number | null;
  requestedVal: number;
}

export type StockCorrectionStatus = 'pending' | 'approved' | 'rejected';

export interface StockCorrectionRequest {
  id: string;
  branch: string;
  department: 'Bar' | 'Bakery';
  targetDate: string;
  requestedBy: string;
  requestedByRole?: string;
  requestedAt: string;
  reason: string;
  items: StockCorrectionItem[];
  status: StockCorrectionStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  sourceLogId?: string;
}

export interface WasteLogEntry {
  id: string;
  timestamp: string;
  date: string;
  department: 'Bar' | 'Bakery' | 'Kitchen';
  ingredientId: string;
  ingredientName: string; // snapshot in case it's deleted
  quantity: number;
  unit: string;
  cause: string;
  solution: string;
  imageUrl?: string;
  recorderName: string;
  branch?: Branch;
}

export interface RnDReportEntry {
  id: string;
  timestamp: string;
  date: string;
  menuNameTH: string;
  menuNameEN: string;
  productLooks: string;
  component: string;
  taste: string | string[];
  flavor: string | string[];
  tasteResult: string | string[];
  improvements: string | string[];
  commenterName?: string;
  imageUrl?: string;
  imageUrls?: string[];
  recorderName: string;
  branch?: Branch;
}

export type MaintenanceType = 'Preventive' | 'Repair' | 'Inspection' | 'Calibration' | 'PartReplacement';
export type MaintenanceStatus = 'Completed' | 'Pending' | 'Scheduled';

export interface MaintenancePartItem {
  id?: string;
  name: string;
  cost: number | '';
}

export interface MaintenanceEquipmentItem {
  id?: string;
  equipmentName: string;
  equipmentCode: string;
  category: string;
  department?: 'Bar' | 'Bakery' | 'General';
  maintenanceType?: MaintenanceType;
  status?: MaintenanceStatus;
  details?: string;
  partsItems?: MaintenancePartItem[];
  performedBy?: 'Internal' | 'Vendor';
  technicianName?: string;
  contactNumber?: string;
  nextServiceDate?: string;
  notes?: string;
  imageUrls?: string[];
  cost?: number;
}

export interface MaintenanceRecord {
  id: string;
  timestamp: string;
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  branch: Branch;
  department: 'Bar' | 'Bakery' | 'General';
  equipmentName: string;
  equipmentCode?: string;
  category: string;
  maintenanceType: MaintenanceType;
  status: MaintenanceStatus;
  details: string;
  partsReplaced?: string;
  cost?: number;
  performedBy: 'Internal' | 'Vendor';
  technicianName?: string;
  contactNumber?: string;
  nextServiceDate?: string; // YYYY-MM-DD
  imageUrl?: string;
  imageUrls?: string[];
  recorderName: string;
  notes?: string;
  equipmentList?: MaintenanceEquipmentItem[];
  partsItems?: MaintenancePartItem[];
}

export interface MaintenanceEquipmentMaster {
  id: string;
  branch: Branch;
  name: string;
  code?: string;
  category?: string;
  department?: 'Bar' | 'Bakery' | 'General';
}

export interface MaintenanceCategoryMaster {
  id: string;
  branch: Branch;
  name: string;
}

export interface MaintenanceVendorMaster {
  id: string;
  branch: Branch;
  name: string;
  serviceDetails?: string;
  phone?: string;
}

export type PermissionLevel = 'Hidden' | 'Review' | 'Edit';

export interface AppPermissions {
  dashboardBar: PermissionLevel;
  dashboardBakery: PermissionLevel;
  leaveDashboard?: PermissionLevel;
  personnelLeave?: PermissionLevel;
  leaveHistory?: PermissionLevel;
  // Stock Table
  stockTableBar: PermissionLevel;
  stockTableBakery: PermissionLevel;
  bakeryPlan: PermissionLevel;
  bakeryPlan_production?: PermissionLevel;
  bakeryPlan_sales?: PermissionLevel;
  // Receiving
  barReceiving: PermissionLevel;
  bakeryReceiving: PermissionLevel;
  // Daily Count
  dailyStockCountBar: PermissionLevel;
  dailyStockCountBakery: PermissionLevel;
  // Checklists
  checklistsBar: PermissionLevel;
  checklistsBakery: PermissionLevel;
  // Reports & History
  purchasingReport: PermissionLevel;
  orderedItems?: PermissionLevel;
  rndReport: PermissionLevel;
  maintenanceReport?: PermissionLevel;
  historyLogs: PermissionLevel;
  historyChecklist: PermissionLevel;
  historyWaste: PermissionLevel;
  historyReceiving: PermissionLevel;
  
  manageIngredients: PermissionLevel;
  adminTools: PermissionLevel;
  canEditDateRange?: boolean;
  prodcalc?: PermissionLevel;
  ProdCalc?: PermissionLevel;
  prodcalc_ingredients?: PermissionLevel;
  prodcalc_recipes?: PermissionLevel;
  prodcalc_reports?: PermissionLevel;
  hellocrenn?: PermissionLevel;
  hellocrenn_dashboard?: PermissionLevel;
  hellocrenn_scan?: PermissionLevel;
  hellocrenn_history?: PermissionLevel;
  hellocrenn_corrections?: PermissionLevel;
  hellocrenn_corrections_requests?: PermissionLevel;
  hellocrenn_corrections_devices?: PermissionLevel;
  hellocrenn_corrections_audit?: PermissionLevel;
  hellocrenn_shifts?: PermissionLevel;
  hellocrenn_shifts_templates?: PermissionLevel;
  hellocrenn_shifts_employees?: PermissionLevel;
  hellocrenn_shifts_holidays?: PermissionLevel;
  hellocrenn_settings?: PermissionLevel;
  leaveportal?: PermissionLevel;
  sop?: PermissionLevel;
  paysnap?: PermissionLevel;
  paysnap_runs?: PermissionLevel;
  paysnap_compensation?: PermissionLevel;
  paysnap_rules?: PermissionLevel;
}

export const canAccessProdCalc = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!canViewPage(user, 'prodcalc', roleTemplates)) return false;
  return (
    canViewPage(user, 'prodcalc_ingredients', roleTemplates) ||
    canViewPage(user, 'prodcalc_recipes', roleTemplates) ||
    canViewPage(user, 'prodcalc_reports', roleTemplates)
  );
};

export const canAccessBakeryPlan = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!canViewPage(user, 'bakeryPlan', roleTemplates)) return false;
  return (
    canViewPage(user, 'bakeryPlan_production', roleTemplates) ||
    canViewPage(user, 'bakeryPlan_sales', roleTemplates)
  );
};

export const canAccessHelloCrenn = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!canViewPage(user, 'hellocrenn', roleTemplates)) return false;
  const hasCorrections =
    canViewPage(user, 'hellocrenn_corrections', roleTemplates) &&
    (canViewPage(user, 'hellocrenn_corrections_requests', roleTemplates) ||
      canViewPage(user, 'hellocrenn_corrections_devices', roleTemplates) ||
      canViewPage(user, 'hellocrenn_corrections_audit', roleTemplates));
  const hasShifts =
    canViewPage(user, 'hellocrenn_shifts', roleTemplates) &&
    (canViewPage(user, 'hellocrenn_shifts_templates', roleTemplates) ||
      canViewPage(user, 'hellocrenn_shifts_employees', roleTemplates) ||
      canViewPage(user, 'hellocrenn_shifts_holidays', roleTemplates));
  return (
    canViewPage(user, 'hellocrenn_dashboard', roleTemplates) ||
    canViewPage(user, 'hellocrenn_scan', roleTemplates) ||
    canViewPage(user, 'hellocrenn_history', roleTemplates) ||
    hasCorrections ||
    hasShifts ||
    canViewPage(user, 'hellocrenn_settings', roleTemplates)
  );
};

export const canAccessLeavePortal = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!canViewPage(user, 'leaveportal', roleTemplates)) return false;
  return (
    canViewPage(user, 'leaveDashboard', roleTemplates) ||
    canViewPage(user, 'personnelLeave', roleTemplates) ||
    canViewPage(user, 'leaveHistory', roleTemplates)
  );
};

export const canAccessSop = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!canViewPage(user, 'sop', roleTemplates)) return false;
  return canViewPage(user, 'rndReport', roleTemplates);
};

export const canAccessPaySnap = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!canViewPage(user, 'paysnap', roleTemplates)) return false;
  return (
    canViewPage(user, 'paysnap_runs', roleTemplates) ||
    canViewPage(user, 'paysnap_compensation', roleTemplates) ||
    canViewPage(user, 'paysnap_rules', roleTemplates)
  );
};

export const canAccessLeaveDashboard = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined
): boolean => {
  return canViewPage(user, 'leaveDashboard');
};

export const canAccessPersonnelLeave = (
  user: { name?: string; role?: any; permissions?: any; branch?: string } | null | undefined
): boolean => {
  return canViewPage(user, 'personnelLeave');
};

export type EmploymentStatus = 'Full Time' | 'Part Time' | 'Probation';

export interface AppUser {
  id: string;
  name: string;
  role: string;
  password?: string;
  permissions?: AppPermissions;
  branch?: Branch;
  avatar?: string;
  image?: string;
  birthDate?: string;
  birth_date?: string;
  employmentStatus?: EmploymentStatus | string;
  employment_status?: string;
  startDate?: string;
  start_date?: string;
}

export const BAR_CATEGORIES = [
  'Coffee',
  'Milk & Dairy',
  'Syrups',
  'Powders',
  'Packaging',
  'Supplies',
  'Others',
];

export const BAKERY_CATEGORIES = [
  'แป้ง (Flours)',
  'ผลไม้ (Fruits)',
  'ผลิตภัณฑ์นม (Dairy)',
  'ช็อกโกแลตและชา (Chocolate & Tea)',
  'ถั่วและธัญพืช (Nuts & Seeds)',
  'เนื้อสัตว์และไข่ (Meats & Eggs)',
  'น้ำตาลและไซรัป (Sugar & Syrups)',
  'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)',
  'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)',
  'ผลิตภัณฑ์ทำความสะอาด (Cleaning Supplies)',
  'อื่นๆ (Others)'
];

export const CATEGORIES = [...BAR_CATEGORIES, ...BAKERY_CATEGORIES];
