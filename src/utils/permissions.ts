export type PagePermission = 'read' | 'edit' | 'hidden';

export type PagePermKey =
  | 'dashboard'
  | 'leaveDashboard'
  | 'personnelLeave'
  | 'leaveHistory'
  | 'dailySales'
  | 'dailyBakery'
  | 'bar_stock'
  | 'bar_receiving'
  | 'bar_stockcount'
  | 'bar_waste'
  | 'bar_checkin'
  | 'bar_coffeeWaste'
  | 'kitchen_stock'
  | 'kitchen_receiving'
  | 'kitchen_stockcount'
  | 'kitchen_waste'
  | 'kitchen_checkin'
  | 'bakeryPlan'
  | 'bakeryPlan_production'
  | 'bakeryPlan_sales'
  | 'purchasing'
  | 'orderedItems'
  | 'rndReport'
  | 'maintenanceReport'
  | 'history_edit'
  | 'history_checkin'
  | 'history_stock'
  | 'history_receiving'
  | 'history_bakery'
  | 'userSettings'
  | 'prodcalc'
  | 'prodcalc_ingredients'
  | 'prodcalc_recipes'
  | 'prodcalc_reports'
  | 'hellocrenn'
  | 'hellocrenn_dashboard'
  | 'hellocrenn_scan'
  | 'hellocrenn_history'
  | 'hellocrenn_corrections'
  | 'hellocrenn_corrections_requests'
  | 'hellocrenn_corrections_devices'
  | 'hellocrenn_corrections_audit'
  | 'hellocrenn_shifts'
  | 'hellocrenn_shifts_templates'
  | 'hellocrenn_shifts_employees'
  | 'hellocrenn_shifts_holidays'
  | 'hellocrenn_settings'
  | 'leaveportal'
  | 'sop'
  | 'paysnap'
  | 'paysnap_runs'
  | 'paysnap_compensation'
  | 'paysnap_rules';

export const resolveChildPermission = (
  parent: PagePermission,
  child: PagePermission
): PagePermission => {
  if (parent === 'hidden' || child === 'hidden') return 'hidden';
  if (parent === 'read' || child === 'read') return 'read';
  return 'edit';
};

export interface UserPermissions {
  // General
  dashboard: PagePermission;
  leaveDashboard: PagePermission;
  personnelLeave: PagePermission;
  leaveHistory: PagePermission;
  dailySales: PagePermission;
  dailyBakery: PagePermission;

  // บาร์ (Bar)
  bar_stock: PagePermission;
  bar_receiving: PagePermission;
  bar_stockcount: PagePermission;
  bar_waste: PagePermission;
  bar_checkin: PagePermission;
  bar_coffeeWaste: PagePermission;

  // ครัว (Kitchen/Bakery)
  kitchen_stock: PagePermission;
  kitchen_receiving: PagePermission;
  kitchen_stockcount: PagePermission;
  kitchen_waste: PagePermission;
  kitchen_checkin: PagePermission;
  bakeryPlan: PagePermission;
  bakeryPlan_production: PagePermission;
  bakeryPlan_sales: PagePermission;

  // รายงานรวม
  purchasing: PagePermission;
  orderedItems: PagePermission;
  rndReport: PagePermission;
  maintenanceReport: PagePermission;

  // ประวัติ
  history_edit: PagePermission;
  history_checkin: PagePermission;
  history_stock: PagePermission;
  history_receiving: PagePermission;
  history_bakery: PagePermission;

  // Admin
  userSettings: PagePermission;
  canEditDateRange: boolean;

  // Add-ons / Sub-apps (ProdCalc & Hello, Crenn)
  prodcalc: PagePermission;
  prodcalc_ingredients: PagePermission;
  prodcalc_recipes: PagePermission;
  prodcalc_reports: PagePermission;
  hellocrenn: PagePermission;
  hellocrenn_dashboard: PagePermission;
  hellocrenn_scan: PagePermission;
  hellocrenn_history: PagePermission;
  hellocrenn_corrections: PagePermission;
  hellocrenn_corrections_requests: PagePermission;
  hellocrenn_corrections_devices: PagePermission;
  hellocrenn_corrections_audit: PagePermission;
  hellocrenn_shifts: PagePermission;
  hellocrenn_shifts_templates: PagePermission;
  hellocrenn_shifts_employees: PagePermission;
  hellocrenn_shifts_holidays: PagePermission;
  hellocrenn_settings: PagePermission;
  leaveportal: PagePermission;
  sop: PagePermission;
  paysnap: PagePermission;
  paysnap_runs: PagePermission;
  paysnap_compensation: PagePermission;
  paysnap_rules: PagePermission;

  [key: string]: any;
}

export type RoleTemplateMap = Record<string, UserPermissions>;

export const applyRoleDefaults = (role: string): UserPermissions => {
  const r = (role || '').toUpperCase().trim();
  if (r === 'CO-FOUNDER' || r === 'COFOUNDER' || r === 'ADMIN' || r === 'OWNER') {
    return {
      dashboard: 'edit',
      leaveDashboard: 'edit',
      personnelLeave: 'edit',
      leaveHistory: 'edit',
      dailySales: 'edit',
      dailyBakery: 'edit',
      bar_stock: 'edit',
      bar_receiving: 'edit',
      bar_stockcount: 'edit',
      bar_waste: 'edit',
      bar_checkin: 'edit',
      bar_coffeeWaste: 'edit',
      kitchen_stock: 'edit',
      kitchen_receiving: 'edit',
      kitchen_stockcount: 'edit',
      kitchen_waste: 'edit',
      kitchen_checkin: 'edit',
      bakeryPlan: 'edit',
      bakeryPlan_production: 'edit',
      bakeryPlan_sales: 'edit',
      purchasing: 'edit',
      orderedItems: 'edit',
      rndReport: 'edit',
      maintenanceReport: 'edit',
      history_edit: 'edit',
      history_checkin: 'edit',
      history_stock: 'edit',
      history_receiving: 'edit',
      history_bakery: 'edit',
      userSettings: 'edit',
      canEditDateRange: true,
      prodcalc: 'edit',
      prodcalc_ingredients: 'edit',
      prodcalc_recipes: 'edit',
      prodcalc_reports: 'edit',
      hellocrenn: 'edit',
      hellocrenn_dashboard: 'edit',
      hellocrenn_scan: 'edit',
      hellocrenn_history: 'edit',
      hellocrenn_corrections: 'edit',
      hellocrenn_corrections_requests: 'edit',
      hellocrenn_corrections_devices: 'edit',
      hellocrenn_corrections_audit: 'edit',
      hellocrenn_shifts: 'edit',
      hellocrenn_shifts_templates: 'edit',
      hellocrenn_shifts_employees: 'edit',
      hellocrenn_shifts_holidays: 'edit',
      hellocrenn_settings: 'edit',
      leaveportal: 'edit',
      sop: 'edit',
      paysnap: 'edit',
      paysnap_runs: 'edit',
      paysnap_compensation: 'edit',
      paysnap_rules: 'edit',
    };
  }
  if (r === 'BRANCH MANAGER' || r === 'BRANCHMANAGER') {
    return {
      dashboard: 'edit',
      leaveDashboard: 'edit',
      personnelLeave: 'edit',
      leaveHistory: 'edit',
      dailySales: 'edit',
      dailyBakery: 'edit',
      bar_stock: 'edit',
      bar_receiving: 'edit',
      bar_stockcount: 'edit',
      bar_waste: 'edit',
      bar_checkin: 'edit',
      bar_coffeeWaste: 'edit',
      kitchen_stock: 'edit',
      kitchen_receiving: 'edit',
      kitchen_stockcount: 'edit',
      kitchen_waste: 'edit',
      kitchen_checkin: 'edit',
      bakeryPlan: 'edit',
      bakeryPlan_production: 'edit',
      bakeryPlan_sales: 'edit',
      purchasing: 'edit',
      orderedItems: 'edit',
      rndReport: 'edit',
      maintenanceReport: 'edit',
      history_edit: 'edit',
      history_checkin: 'edit',
      history_stock: 'edit',
      history_receiving: 'edit',
      history_bakery: 'edit',
      userSettings: 'hidden',
      canEditDateRange: false,
      prodcalc: 'hidden',
      prodcalc_ingredients: 'hidden',
      prodcalc_recipes: 'hidden',
      prodcalc_reports: 'hidden',
      hellocrenn: 'edit',
      hellocrenn_dashboard: 'hidden',
      hellocrenn_scan: 'edit',
      hellocrenn_history: 'edit',
      hellocrenn_corrections: 'edit',
      hellocrenn_corrections_requests: 'edit',
      hellocrenn_corrections_devices: 'edit',
      hellocrenn_corrections_audit: 'edit',
      hellocrenn_shifts: 'edit',
      hellocrenn_shifts_templates: 'edit',
      hellocrenn_shifts_employees: 'edit',
      hellocrenn_shifts_holidays: 'edit',
      hellocrenn_settings: 'edit',
      leaveportal: 'edit',
      sop: 'edit',
      paysnap: 'hidden',
      paysnap_runs: 'hidden',
      paysnap_compensation: 'hidden',
      paysnap_rules: 'hidden',
    };
  }
  if (r === 'SENIOR BAKER' || r === 'HEAD BAKER') {
    return {
      dashboard: 'read',
      leaveDashboard: 'read',
      personnelLeave: 'edit',
      leaveHistory: 'read',
      dailySales: 'hidden',
      dailyBakery: 'edit',
      bar_stock: 'hidden',
      bar_receiving: 'hidden',
      bar_stockcount: 'hidden',
      bar_waste: 'hidden',
      bar_checkin: 'hidden',
      bar_coffeeWaste: 'hidden',
      kitchen_stock: 'edit',
      kitchen_receiving: 'edit',
      kitchen_stockcount: 'edit',
      kitchen_waste: 'edit',
      kitchen_checkin: 'edit',
      bakeryPlan: 'edit',
      bakeryPlan_production: 'edit',
      bakeryPlan_sales: 'edit',
      purchasing: 'read',
      orderedItems: 'read',
      rndReport: 'edit',
      maintenanceReport: 'read',
      history_edit: 'read',
      history_checkin: 'read',
      history_stock: 'read',
      history_receiving: 'read',
      history_bakery: 'read',
      userSettings: 'hidden',
      canEditDateRange: false,
      prodcalc: 'hidden',
      prodcalc_ingredients: 'hidden',
      prodcalc_recipes: 'hidden',
      prodcalc_reports: 'hidden',
      hellocrenn: 'edit',
      hellocrenn_dashboard: 'hidden',
      hellocrenn_scan: 'edit',
      hellocrenn_history: 'read',
      hellocrenn_corrections: 'edit',
      hellocrenn_corrections_requests: 'edit',
      hellocrenn_corrections_devices: 'edit',
      hellocrenn_corrections_audit: 'read',
      hellocrenn_shifts: 'hidden',
      hellocrenn_shifts_templates: 'hidden',
      hellocrenn_shifts_employees: 'hidden',
      hellocrenn_shifts_holidays: 'hidden',
      hellocrenn_settings: 'hidden',
      leaveportal: 'edit',
      sop: 'edit',
      paysnap: 'hidden',
      paysnap_runs: 'hidden',
      paysnap_compensation: 'hidden',
      paysnap_rules: 'hidden',
    };
  }
  if (r === 'BARISTA' || r === 'BARISTA ASSISTANCE' || r === 'BARISTA ASSISTANT') {
    return {
      dashboard: 'read',
      leaveDashboard: 'read',
      personnelLeave: 'edit',
      leaveHistory: 'read',
      dailySales: 'hidden',
      dailyBakery: 'read',
      bar_stock: 'edit',
      bar_receiving: 'edit',
      bar_stockcount: 'edit',
      bar_waste: 'edit',
      bar_checkin: 'edit',
      bar_coffeeWaste: 'edit',
      kitchen_stock: 'hidden',
      kitchen_receiving: 'hidden',
      kitchen_stockcount: 'hidden',
      kitchen_waste: 'hidden',
      kitchen_checkin: 'hidden',
      bakeryPlan: 'hidden',
      bakeryPlan_production: 'hidden',
      bakeryPlan_sales: 'hidden',
      purchasing: 'read',
      orderedItems: 'read',
      rndReport: 'read',
      maintenanceReport: 'read',
      history_edit: 'read',
      history_checkin: 'read',
      history_stock: 'read',
      history_receiving: 'read',
      history_bakery: 'hidden',
      userSettings: 'hidden',
      canEditDateRange: false,
      prodcalc: 'hidden',
      prodcalc_ingredients: 'hidden',
      prodcalc_recipes: 'hidden',
      prodcalc_reports: 'hidden',
      hellocrenn: 'edit',
      hellocrenn_dashboard: 'hidden',
      hellocrenn_scan: 'edit',
      hellocrenn_history: 'read',
      hellocrenn_corrections: 'edit',
      hellocrenn_corrections_requests: 'edit',
      hellocrenn_corrections_devices: 'edit',
      hellocrenn_corrections_audit: 'read',
      hellocrenn_shifts: 'hidden',
      hellocrenn_shifts_templates: 'hidden',
      hellocrenn_shifts_employees: 'hidden',
      hellocrenn_shifts_holidays: 'hidden',
      hellocrenn_settings: 'hidden',
      leaveportal: 'edit',
      sop: 'read',
      paysnap: 'hidden',
      paysnap_runs: 'hidden',
      paysnap_compensation: 'hidden',
      paysnap_rules: 'hidden',
    };
  }
  // BAKER / JUNIOR BAKER / STAFF / CASHIER / SERVER / CLEANER / custom roles fallback:
  return {
    dashboard: 'read',
    leaveDashboard: 'read',
    personnelLeave: 'edit',
    leaveHistory: 'read',
    dailySales: 'hidden',
    dailyBakery: 'read',
    bar_stock: 'hidden',
    bar_receiving: 'hidden',
    bar_stockcount: 'hidden',
    bar_waste: 'hidden',
    bar_checkin: 'hidden',
    bar_coffeeWaste: 'hidden',
    kitchen_stock: 'read',
    kitchen_receiving: 'read',
    kitchen_stockcount: 'read',
    kitchen_waste: 'read',
    kitchen_checkin: 'read',
    bakeryPlan: 'read',
    bakeryPlan_production: 'read',
    bakeryPlan_sales: 'read',
    purchasing: 'hidden',
    orderedItems: 'hidden',
    rndReport: 'hidden',
    maintenanceReport: 'read',
    history_edit: 'read',
    history_checkin: 'read',
    history_stock: 'read',
    history_receiving: 'read',
    history_bakery: 'read',
    userSettings: 'hidden',
    canEditDateRange: false,
    prodcalc: 'hidden',
    prodcalc_ingredients: 'hidden',
    prodcalc_recipes: 'hidden',
    prodcalc_reports: 'hidden',
    hellocrenn: 'edit',
    hellocrenn_dashboard: 'hidden',
    hellocrenn_scan: 'edit',
    hellocrenn_history: 'read',
    hellocrenn_corrections: 'edit',
    hellocrenn_corrections_requests: 'edit',
    hellocrenn_corrections_devices: 'edit',
    hellocrenn_corrections_audit: 'read',
    hellocrenn_shifts: 'hidden',
    hellocrenn_shifts_templates: 'hidden',
    hellocrenn_shifts_employees: 'hidden',
    hellocrenn_shifts_holidays: 'hidden',
    hellocrenn_settings: 'hidden',
    leaveportal: 'edit',
    sop: 'hidden',
    paysnap: 'hidden',
    paysnap_runs: 'hidden',
    paysnap_compensation: 'hidden',
    paysnap_rules: 'hidden',
  };
};

const toLevel = (val: any, fallback: PagePermission): PagePermission => {
  if (val === 'edit' || val === 'Edit') return 'edit';
  if (val === 'read' || val === 'Read' || val === 'Review') return 'read';
  if (val === 'hidden' || val === 'Hidden') return 'hidden';
  return fallback;
};

export const normalizePermissions = (
  raw: any,
  role: string,
  customDefaults?: UserPermissions | Partial<UserPermissions>
): UserPermissions => {
  const baseDefaults = applyRoleDefaults(role);
  const defaults: UserPermissions = customDefaults
    ? {
        ...baseDefaults,
        ...customDefaults,
        dashboard: toLevel(customDefaults.dashboard, baseDefaults.dashboard),
        leaveDashboard: toLevel(customDefaults.leaveDashboard, baseDefaults.leaveDashboard),
        personnelLeave: toLevel(customDefaults.personnelLeave, baseDefaults.personnelLeave),
        leaveHistory: toLevel(
          customDefaults.leaveHistory !== undefined
            ? customDefaults.leaveHistory
            : customDefaults.leaveDashboard,
          baseDefaults.leaveHistory
        ),
        dailySales: toLevel(customDefaults.dailySales, baseDefaults.dailySales),
        dailyBakery: toLevel(customDefaults.dailyBakery, baseDefaults.dailyBakery),
        bar_stock: toLevel(customDefaults.bar_stock, baseDefaults.bar_stock),
        bar_receiving: toLevel(customDefaults.bar_receiving, baseDefaults.bar_receiving),
        bar_stockcount: toLevel(customDefaults.bar_stockcount, baseDefaults.bar_stockcount),
        bar_waste: toLevel(customDefaults.bar_waste, baseDefaults.bar_waste),
        bar_checkin: toLevel(customDefaults.bar_checkin, baseDefaults.bar_checkin),
        bar_coffeeWaste: toLevel(customDefaults.bar_coffeeWaste, baseDefaults.bar_coffeeWaste),
        kitchen_stock: toLevel(customDefaults.kitchen_stock, baseDefaults.kitchen_stock),
        kitchen_receiving: toLevel(customDefaults.kitchen_receiving, baseDefaults.kitchen_receiving),
        kitchen_stockcount: toLevel(customDefaults.kitchen_stockcount, baseDefaults.kitchen_stockcount),
        kitchen_waste: toLevel(customDefaults.kitchen_waste, baseDefaults.kitchen_waste),
        kitchen_checkin: toLevel(customDefaults.kitchen_checkin, baseDefaults.kitchen_checkin),
        bakeryPlan: toLevel(customDefaults.bakeryPlan, baseDefaults.bakeryPlan),
        bakeryPlan_production: toLevel(
          customDefaults.bakeryPlan_production !== undefined
            ? customDefaults.bakeryPlan_production
            : customDefaults.bakeryPlan,
          baseDefaults.bakeryPlan_production
        ),
        bakeryPlan_sales: toLevel(
          customDefaults.bakeryPlan_sales !== undefined
            ? customDefaults.bakeryPlan_sales
            : customDefaults.bakeryPlan,
          baseDefaults.bakeryPlan_sales
        ),
        purchasing: toLevel(customDefaults.purchasing, baseDefaults.purchasing),
        orderedItems: toLevel(
          customDefaults.orderedItems !== undefined ? customDefaults.orderedItems : customDefaults.purchasing,
          baseDefaults.orderedItems
        ),
        rndReport: toLevel(customDefaults.rndReport, baseDefaults.rndReport),
        maintenanceReport: toLevel(customDefaults.maintenanceReport, baseDefaults.maintenanceReport),
        history_edit: toLevel(customDefaults.history_edit, baseDefaults.history_edit),
        history_checkin: toLevel(customDefaults.history_checkin, baseDefaults.history_checkin),
        history_stock: toLevel(customDefaults.history_stock, baseDefaults.history_stock),
        history_receiving: toLevel(customDefaults.history_receiving, baseDefaults.history_receiving),
        history_bakery: toLevel(customDefaults.history_bakery, baseDefaults.history_bakery),
        userSettings: toLevel(customDefaults.userSettings, baseDefaults.userSettings),
        canEditDateRange:
          typeof customDefaults.canEditDateRange === 'boolean'
            ? customDefaults.canEditDateRange
            : baseDefaults.canEditDateRange,
        prodcalc: toLevel(customDefaults.prodcalc, baseDefaults.prodcalc),
        prodcalc_ingredients: toLevel(
          customDefaults.prodcalc_ingredients !== undefined ? customDefaults.prodcalc_ingredients : customDefaults.prodcalc,
          baseDefaults.prodcalc_ingredients
        ),
        prodcalc_recipes: toLevel(
          customDefaults.prodcalc_recipes !== undefined ? customDefaults.prodcalc_recipes : customDefaults.prodcalc,
          baseDefaults.prodcalc_recipes
        ),
        prodcalc_reports: toLevel(
          customDefaults.prodcalc_reports !== undefined ? customDefaults.prodcalc_reports : customDefaults.prodcalc,
          baseDefaults.prodcalc_reports
        ),
        hellocrenn: toLevel(customDefaults.hellocrenn, baseDefaults.hellocrenn),
        hellocrenn_dashboard: toLevel(
          customDefaults.hellocrenn_dashboard !== undefined
            ? customDefaults.hellocrenn_dashboard
            : customDefaults.hellocrenn === 'hidden'
              ? 'hidden'
              : undefined,
          baseDefaults.hellocrenn_dashboard
        ),
        hellocrenn_scan: toLevel(
          customDefaults.hellocrenn_scan !== undefined ? customDefaults.hellocrenn_scan : customDefaults.hellocrenn,
          baseDefaults.hellocrenn_scan
        ),
        hellocrenn_history: toLevel(
          customDefaults.hellocrenn_history !== undefined
            ? customDefaults.hellocrenn_history
            : customDefaults.hellocrenn === 'hidden'
              ? 'hidden'
              : undefined,
          baseDefaults.hellocrenn_history
        ),
        hellocrenn_corrections: toLevel(
          customDefaults.hellocrenn_corrections !== undefined
            ? customDefaults.hellocrenn_corrections
            : customDefaults.hellocrenn === 'hidden'
              ? 'hidden'
              : customDefaults.hellocrenn === 'read'
                ? 'read'
                : customDefaults.hellocrenn_scan === 'hidden' &&
                    customDefaults.hellocrenn_history === 'hidden' &&
                    customDefaults.hellocrenn_dashboard !== 'edit' &&
                    customDefaults.hellocrenn_settings !== 'edit'
                  ? 'hidden'
                  : undefined,
          baseDefaults.hellocrenn_corrections
        ),
        hellocrenn_corrections_requests: toLevel(
          customDefaults.hellocrenn_corrections_requests !== undefined
            ? customDefaults.hellocrenn_corrections_requests
            : customDefaults.hellocrenn_corrections !== undefined
              ? customDefaults.hellocrenn_corrections
              : customDefaults.hellocrenn === 'hidden'
                ? 'hidden'
                : customDefaults.hellocrenn === 'read'
                  ? 'read'
                  : undefined,
          baseDefaults.hellocrenn_corrections_requests
        ),
        hellocrenn_corrections_devices: toLevel(
          customDefaults.hellocrenn_corrections_devices !== undefined
            ? customDefaults.hellocrenn_corrections_devices
            : customDefaults.hellocrenn_corrections !== undefined
              ? customDefaults.hellocrenn_corrections
              : customDefaults.hellocrenn === 'hidden'
                ? 'hidden'
                : customDefaults.hellocrenn === 'read'
                  ? 'read'
                  : undefined,
          baseDefaults.hellocrenn_corrections_devices
        ),
        hellocrenn_corrections_audit: toLevel(
          customDefaults.hellocrenn_corrections_audit !== undefined
            ? customDefaults.hellocrenn_corrections_audit
            : customDefaults.hellocrenn_corrections === 'hidden' || customDefaults.hellocrenn === 'hidden'
              ? 'hidden'
              : customDefaults.hellocrenn_corrections === 'read' || customDefaults.hellocrenn === 'read'
                ? 'read'
                : undefined,
          baseDefaults.hellocrenn_corrections_audit
        ),
        hellocrenn_shifts: toLevel(
          customDefaults.hellocrenn_shifts !== undefined
            ? customDefaults.hellocrenn_shifts
            : customDefaults.hellocrenn === 'hidden'
              ? 'hidden'
              : customDefaults.hellocrenn_settings !== undefined
                ? customDefaults.hellocrenn_settings
                : undefined,
          baseDefaults.hellocrenn_shifts
        ),
        hellocrenn_shifts_templates: toLevel(
          customDefaults.hellocrenn_shifts_templates !== undefined
            ? customDefaults.hellocrenn_shifts_templates
            : customDefaults.hellocrenn_shifts !== undefined
              ? customDefaults.hellocrenn_shifts
              : customDefaults.hellocrenn === 'hidden'
                ? 'hidden'
                : customDefaults.hellocrenn_settings !== undefined
                  ? customDefaults.hellocrenn_settings
                  : undefined,
          baseDefaults.hellocrenn_shifts_templates
        ),
        hellocrenn_shifts_employees: toLevel(
          customDefaults.hellocrenn_shifts_employees !== undefined
            ? customDefaults.hellocrenn_shifts_employees
            : customDefaults.hellocrenn_shifts !== undefined
              ? customDefaults.hellocrenn_shifts
              : customDefaults.hellocrenn === 'hidden'
                ? 'hidden'
                : customDefaults.hellocrenn_settings !== undefined
                  ? customDefaults.hellocrenn_settings
                  : undefined,
          baseDefaults.hellocrenn_shifts_employees
        ),
        hellocrenn_shifts_holidays: toLevel(
          customDefaults.hellocrenn_shifts_holidays !== undefined
            ? customDefaults.hellocrenn_shifts_holidays
            : customDefaults.hellocrenn_shifts !== undefined
              ? customDefaults.hellocrenn_shifts
              : customDefaults.hellocrenn === 'hidden'
                ? 'hidden'
                : customDefaults.hellocrenn_settings !== undefined
                  ? customDefaults.hellocrenn_settings
                  : undefined,
          baseDefaults.hellocrenn_shifts_holidays
        ),
        hellocrenn_settings: toLevel(
          customDefaults.hellocrenn_settings !== undefined
            ? customDefaults.hellocrenn_settings
            : customDefaults.hellocrenn === 'hidden'
              ? 'hidden'
              : undefined,
          baseDefaults.hellocrenn_settings
        ),
        leaveportal: toLevel(
          customDefaults.leaveportal !== undefined
            ? customDefaults.leaveportal
            : customDefaults.leaveDashboard === 'hidden' && customDefaults.personnelLeave === 'hidden'
              ? 'hidden'
              : undefined,
          baseDefaults.leaveportal
        ),
        sop: toLevel(
          customDefaults.sop !== undefined
            ? customDefaults.sop
            : customDefaults.rndReport === 'hidden'
              ? 'hidden'
              : customDefaults.rndReport === 'read'
                ? 'read'
                : customDefaults.rndReport === 'edit'
                  ? 'edit'
                  : undefined,
          baseDefaults.sop
        ),
        paysnap: toLevel(customDefaults.paysnap, baseDefaults.paysnap),
        paysnap_runs: toLevel(customDefaults.paysnap_runs, baseDefaults.paysnap_runs),
        paysnap_compensation: toLevel(customDefaults.paysnap_compensation, baseDefaults.paysnap_compensation),
        paysnap_rules: toLevel(customDefaults.paysnap_rules, baseDefaults.paysnap_rules),
      }
    : baseDefaults;

  if (!raw) return defaults;
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return defaults;
    }
  }
  if (typeof parsed !== 'object' || parsed === null) return defaults;

  return {
    dashboard: toLevel(
      parsed.dashboard !== undefined ? parsed.dashboard : parsed.dashboardBar || parsed.dashboardBakery,
      defaults.dashboard
    ),
    leaveDashboard: toLevel(parsed.leaveDashboard, defaults.leaveDashboard),
    personnelLeave: toLevel(parsed.personnelLeave, defaults.personnelLeave),
    leaveHistory: toLevel(
      parsed.leaveHistory !== undefined
        ? parsed.leaveHistory
        : parsed.leaveDashboard,
      defaults.leaveHistory
    ),
    dailySales: toLevel(
      parsed.dailySales !== undefined ? parsed.dailySales : parsed.dailyRecord,
      defaults.dailySales
    ),
    dailyBakery: toLevel(
      parsed.dailyBakery !== undefined ? parsed.dailyBakery : parsed.dailyRecord,
      defaults.dailyBakery
    ),

    bar_stock: toLevel(
      parsed.bar_stock !== undefined ? parsed.bar_stock : parsed.stockTableBar,
      defaults.bar_stock
    ),
    bar_receiving: toLevel(
      parsed.bar_receiving !== undefined ? parsed.bar_receiving : parsed.barReceiving,
      defaults.bar_receiving
    ),
    bar_stockcount: toLevel(
      parsed.bar_stockcount !== undefined ? parsed.bar_stockcount : parsed.dailyStockCountBar,
      defaults.bar_stockcount
    ),
    bar_waste: toLevel(
      parsed.bar_waste !== undefined ? parsed.bar_waste : parsed.wasteReport,
      defaults.bar_waste
    ),
    bar_checkin: toLevel(
      parsed.bar_checkin !== undefined ? parsed.bar_checkin : parsed.checklistsBar,
      defaults.bar_checkin
    ),
    bar_coffeeWaste: toLevel(
      parsed.bar_coffeeWaste !== undefined ? parsed.bar_coffeeWaste : parsed.historyWaste,
      defaults.bar_coffeeWaste
    ),

    kitchen_stock: toLevel(
      parsed.kitchen_stock !== undefined ? parsed.kitchen_stock : parsed.stockTableBakery,
      defaults.kitchen_stock
    ),
    kitchen_receiving: toLevel(
      parsed.kitchen_receiving !== undefined ? parsed.kitchen_receiving : parsed.bakeryReceiving,
      defaults.kitchen_receiving
    ),
    kitchen_stockcount: toLevel(
      parsed.kitchen_stockcount !== undefined ? parsed.kitchen_stockcount : parsed.dailyStockCountBakery,
      defaults.kitchen_stockcount
    ),
    kitchen_waste: toLevel(
      parsed.kitchen_waste !== undefined ? parsed.kitchen_waste : parsed.wasteReport,
      defaults.kitchen_waste
    ),
    kitchen_checkin: toLevel(
      parsed.kitchen_checkin !== undefined ? parsed.kitchen_checkin : parsed.checklistsBakery,
      defaults.kitchen_checkin
    ),
    bakeryPlan: toLevel(parsed.bakeryPlan, defaults.bakeryPlan),
    bakeryPlan_production: toLevel(
      parsed.bakeryPlan_production !== undefined
        ? parsed.bakeryPlan_production
        : parsed.bakeryPlan,
      defaults.bakeryPlan_production
    ),
    bakeryPlan_sales: toLevel(
      parsed.bakeryPlan_sales !== undefined
        ? parsed.bakeryPlan_sales
        : parsed.bakeryPlan,
      defaults.bakeryPlan_sales
    ),

    purchasing: toLevel(
      parsed.purchasing !== undefined ? parsed.purchasing : parsed.purchasingReport,
      defaults.purchasing
    ),
    orderedItems: toLevel(
      parsed.orderedItems !== undefined
        ? parsed.orderedItems
        : parsed.purchasing !== undefined
          ? parsed.purchasing
          : parsed.purchasingReport,
      defaults.orderedItems
    ),
    rndReport: toLevel(parsed.rndReport, defaults.rndReport),
    maintenanceReport: toLevel(parsed.maintenanceReport, defaults.maintenanceReport),

    history_edit: toLevel(
      parsed.history_edit !== undefined ? parsed.history_edit : parsed.historyLogs,
      defaults.history_edit
    ),
    history_checkin: toLevel(
      parsed.history_checkin !== undefined ? parsed.history_checkin : parsed.historyChecklist,
      defaults.history_checkin
    ),
    history_stock: toLevel(
      parsed.history_stock !== undefined ? parsed.history_stock : parsed.historyLogs,
      defaults.history_stock
    ),
    history_receiving: toLevel(
      parsed.history_receiving !== undefined ? parsed.history_receiving : parsed.historyReceiving,
      defaults.history_receiving
    ),
    history_bakery: toLevel(
      parsed.history_bakery !== undefined ? parsed.history_bakery : parsed.historyBakery,
      defaults.history_bakery
    ),

    userSettings: toLevel(
      parsed.userSettings !== undefined ? parsed.userSettings : parsed.adminTools,
      defaults.userSettings
    ),
    canEditDateRange:
      typeof parsed.canEditDateRange === 'boolean' ? parsed.canEditDateRange : defaults.canEditDateRange,
    prodcalc: toLevel(
      parsed.prodcalc !== undefined ? parsed.prodcalc : parsed.ProdCalc || parsed.prodCalc,
      defaults.prodcalc || 'hidden'
    ),
    prodcalc_ingredients: toLevel(
      parsed.prodcalc_ingredients !== undefined
        ? parsed.prodcalc_ingredients
        : parsed.prodcalc !== undefined
          ? parsed.prodcalc
          : parsed.ProdCalc || parsed.prodCalc,
      defaults.prodcalc_ingredients || 'hidden'
    ),
    prodcalc_recipes: toLevel(
      parsed.prodcalc_recipes !== undefined
        ? parsed.prodcalc_recipes
        : parsed.prodcalc !== undefined
          ? parsed.prodcalc
          : parsed.ProdCalc || parsed.prodCalc,
      defaults.prodcalc_recipes || 'hidden'
    ),
    prodcalc_reports: toLevel(
      parsed.prodcalc_reports !== undefined
        ? parsed.prodcalc_reports
        : parsed.prodcalc !== undefined
          ? parsed.prodcalc
          : parsed.ProdCalc || parsed.prodCalc,
      defaults.prodcalc_reports || 'hidden'
    ),
    hellocrenn: toLevel(
      parsed.hellocrenn !== undefined ? parsed.hellocrenn : parsed.helloCrenn,
      defaults.hellocrenn || 'edit'
    ),
    hellocrenn_dashboard: toLevel(
      parsed.hellocrenn_dashboard !== undefined
        ? parsed.hellocrenn_dashboard
        : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
          ? 'hidden'
          : undefined,
      defaults.hellocrenn_dashboard || 'hidden'
    ),
    hellocrenn_scan: toLevel(
      parsed.hellocrenn_scan !== undefined
        ? parsed.hellocrenn_scan
        : parsed.hellocrenn !== undefined
          ? parsed.hellocrenn
          : parsed.helloCrenn,
      defaults.hellocrenn_scan || 'edit'
    ),
    hellocrenn_history: toLevel(
      parsed.hellocrenn_history !== undefined
        ? parsed.hellocrenn_history
        : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
          ? 'hidden'
          : parsed.hellocrenn === 'read' || parsed.helloCrenn === 'read'
            ? 'read'
            : undefined,
      defaults.hellocrenn_history || 'read'
    ),
    hellocrenn_corrections: toLevel(
      parsed.hellocrenn_corrections !== undefined
        ? parsed.hellocrenn_corrections
        : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
          ? 'hidden'
          : parsed.hellocrenn === 'read' || parsed.helloCrenn === 'read'
            ? 'read'
            : parsed.hellocrenn_scan === 'hidden' &&
                parsed.hellocrenn_history === 'hidden' &&
                parsed.hellocrenn_dashboard !== 'edit' &&
                parsed.hellocrenn_settings !== 'edit'
              ? 'hidden'
              : undefined,
      defaults.hellocrenn_corrections || 'edit'
    ),
    hellocrenn_corrections_requests: toLevel(
      parsed.hellocrenn_corrections_requests !== undefined
        ? parsed.hellocrenn_corrections_requests
        : parsed.hellocrenn_corrections !== undefined
          ? parsed.hellocrenn_corrections
          : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
            ? 'hidden'
            : parsed.hellocrenn === 'read' || parsed.helloCrenn === 'read'
              ? 'read'
              : undefined,
      defaults.hellocrenn_corrections_requests || 'edit'
    ),
    hellocrenn_corrections_devices: toLevel(
      parsed.hellocrenn_corrections_devices !== undefined
        ? parsed.hellocrenn_corrections_devices
        : parsed.hellocrenn_corrections !== undefined
          ? parsed.hellocrenn_corrections
          : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
            ? 'hidden'
            : parsed.hellocrenn === 'read' || parsed.helloCrenn === 'read'
              ? 'read'
              : undefined,
      defaults.hellocrenn_corrections_devices || 'edit'
    ),
    hellocrenn_corrections_audit: toLevel(
      parsed.hellocrenn_corrections_audit !== undefined
        ? parsed.hellocrenn_corrections_audit
        : parsed.hellocrenn_corrections === 'hidden' ||
            parsed.hellocrenn === 'hidden' ||
            parsed.helloCrenn === 'hidden'
          ? 'hidden'
          : parsed.hellocrenn_corrections === 'read' ||
              parsed.hellocrenn === 'read' ||
              parsed.helloCrenn === 'read'
            ? 'read'
            : undefined,
      defaults.hellocrenn_corrections_audit || 'read'
    ),
    hellocrenn_shifts: toLevel(
      parsed.hellocrenn_shifts !== undefined
        ? parsed.hellocrenn_shifts
        : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
          ? 'hidden'
          : parsed.hellocrenn_settings !== undefined
            ? parsed.hellocrenn_settings
            : undefined,
      defaults.hellocrenn_shifts || 'hidden'
    ),
    hellocrenn_shifts_templates: toLevel(
      parsed.hellocrenn_shifts_templates !== undefined
        ? parsed.hellocrenn_shifts_templates
        : parsed.hellocrenn_shifts !== undefined
          ? parsed.hellocrenn_shifts
          : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
            ? 'hidden'
            : parsed.hellocrenn_settings !== undefined
              ? parsed.hellocrenn_settings
              : undefined,
      defaults.hellocrenn_shifts_templates || 'hidden'
    ),
    hellocrenn_shifts_employees: toLevel(
      parsed.hellocrenn_shifts_employees !== undefined
        ? parsed.hellocrenn_shifts_employees
        : parsed.hellocrenn_shifts !== undefined
          ? parsed.hellocrenn_shifts
          : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
            ? 'hidden'
            : parsed.hellocrenn_settings !== undefined
              ? parsed.hellocrenn_settings
              : undefined,
      defaults.hellocrenn_shifts_employees || 'hidden'
    ),
    hellocrenn_shifts_holidays: toLevel(
      parsed.hellocrenn_shifts_holidays !== undefined
        ? parsed.hellocrenn_shifts_holidays
        : parsed.hellocrenn_shifts !== undefined
          ? parsed.hellocrenn_shifts
          : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
            ? 'hidden'
            : parsed.hellocrenn_settings !== undefined
              ? parsed.hellocrenn_settings
              : undefined,
      defaults.hellocrenn_shifts_holidays || 'hidden'
    ),
    hellocrenn_settings: toLevel(
      parsed.hellocrenn_settings !== undefined
        ? parsed.hellocrenn_settings
        : parsed.hellocrenn === 'hidden' || parsed.helloCrenn === 'hidden'
          ? 'hidden'
          : undefined,
      defaults.hellocrenn_settings || 'hidden'
    ),
    leaveportal: toLevel(
      parsed.leaveportal !== undefined
        ? parsed.leaveportal
        : parsed.leavePortal !== undefined
          ? parsed.leavePortal
          : parsed.leaveDashboard === 'hidden' && parsed.personnelLeave === 'hidden'
            ? 'hidden'
            : undefined,
      defaults.leaveportal || 'edit'
    ),
    sop: toLevel(
      parsed.sop !== undefined
        ? parsed.sop
        : parsed.SOP !== undefined
          ? parsed.SOP
          : parsed.rndReport !== undefined
            ? parsed.rndReport
            : undefined,
      defaults.sop || 'hidden'
    ),
    paysnap: toLevel(
      parsed.paysnap !== undefined ? parsed.paysnap : parsed.PaySnap,
      defaults.paysnap || 'hidden'
    ),
    paysnap_runs: toLevel(parsed.paysnap_runs, defaults.paysnap_runs || 'hidden'),
    paysnap_compensation: toLevel(
      parsed.paysnap_compensation,
      defaults.paysnap_compensation || 'hidden'
    ),
    paysnap_rules: toLevel(parsed.paysnap_rules, defaults.paysnap_rules || 'hidden'),
  };
};

export const buildSavePermissions = (perms: UserPermissions) => {
  const toLegacy = (lvl: PagePermission) =>
    lvl === 'edit' ? 'Edit' : lvl === 'read' ? 'Review' : 'Hidden';
  return {
    ...perms,
    dashboard: perms.dashboard,
    leaveDashboard: perms.leaveDashboard,
    personnelLeave: perms.personnelLeave,
    leaveHistory: perms.leaveHistory,
    dailySales: perms.dailySales,
    dailyBakery: perms.dailyBakery,
    bar_stock: perms.bar_stock,
    bar_receiving: perms.bar_receiving,
    bar_stockcount: perms.bar_stockcount,
    bar_waste: perms.bar_waste,
    bar_checkin: perms.bar_checkin,
    bar_coffeeWaste: perms.bar_coffeeWaste,
    kitchen_stock: perms.kitchen_stock,
    kitchen_receiving: perms.kitchen_receiving,
    kitchen_stockcount: perms.kitchen_stockcount,
    kitchen_waste: perms.kitchen_waste,
    kitchen_checkin: perms.kitchen_checkin,
    bakeryPlan: perms.bakeryPlan,
    bakeryPlan_production: perms.bakeryPlan_production ?? perms.bakeryPlan ?? 'read',
    bakeryPlan_sales: perms.bakeryPlan_sales ?? perms.bakeryPlan ?? 'read',
    purchasing: perms.purchasing,
    orderedItems: perms.orderedItems ?? perms.purchasing,
    rndReport: perms.rndReport,
    maintenanceReport: perms.maintenanceReport,
    history_edit: perms.history_edit,
    history_checkin: perms.history_checkin,
    history_stock: perms.history_stock,
    history_receiving: perms.history_receiving,
    history_bakery: perms.history_bakery,
    userSettings: perms.userSettings,
    canEditDateRange: !!perms.canEditDateRange,
    prodcalc: perms.prodcalc || 'hidden',
    prodcalc_ingredients: perms.prodcalc_ingredients ?? perms.prodcalc ?? 'hidden',
    prodcalc_recipes: perms.prodcalc_recipes ?? perms.prodcalc ?? 'hidden',
    prodcalc_reports: perms.prodcalc_reports ?? perms.prodcalc ?? 'hidden',
    hellocrenn: perms.hellocrenn || 'edit',
    hellocrenn_dashboard: perms.hellocrenn_dashboard ?? 'hidden',
    hellocrenn_scan: perms.hellocrenn_scan ?? perms.hellocrenn ?? 'edit',
    hellocrenn_history: perms.hellocrenn_history ?? 'read',
    hellocrenn_corrections: perms.hellocrenn_corrections ?? 'edit',
    hellocrenn_corrections_requests:
      perms.hellocrenn_corrections_requests ?? perms.hellocrenn_corrections ?? 'edit',
    hellocrenn_corrections_devices:
      perms.hellocrenn_corrections_devices ?? perms.hellocrenn_corrections ?? 'edit',
    hellocrenn_corrections_audit: perms.hellocrenn_corrections_audit ?? 'read',
    hellocrenn_shifts: perms.hellocrenn_shifts ?? perms.hellocrenn_settings ?? 'hidden',
    hellocrenn_shifts_templates:
      perms.hellocrenn_shifts_templates ?? perms.hellocrenn_shifts ?? perms.hellocrenn_settings ?? 'hidden',
    hellocrenn_shifts_employees:
      perms.hellocrenn_shifts_employees ?? perms.hellocrenn_shifts ?? perms.hellocrenn_settings ?? 'hidden',
    hellocrenn_shifts_holidays:
      perms.hellocrenn_shifts_holidays ?? perms.hellocrenn_shifts ?? perms.hellocrenn_settings ?? 'hidden',
    hellocrenn_settings: perms.hellocrenn_settings ?? 'hidden',
    leaveportal: perms.leaveportal || 'edit',
    sop: perms.sop || 'hidden',
    paysnap: perms.paysnap || 'hidden',
    paysnap_runs: perms.paysnap_runs || 'hidden',
    paysnap_compensation: perms.paysnap_compensation || 'hidden',
    paysnap_rules: perms.paysnap_rules || 'hidden',

    // Legacy fields for backward compatibility
    dailyRecord: perms.dailySales,
    dashboardBar: toLegacy(perms.dashboard),
    dashboardBakery: toLegacy(perms.dashboard),
    stockTableBar: toLegacy(perms.bar_stock),
    stockTableBakery: toLegacy(perms.kitchen_stock),
    barReceiving: toLegacy(perms.bar_receiving),
    bakeryReceiving: toLegacy(perms.kitchen_receiving),
    dailyStockCountBar: toLegacy(perms.bar_stockcount),
    dailyStockCountBakery: toLegacy(perms.kitchen_stockcount),
    checklistsBar: toLegacy(perms.bar_checkin),
    checklistsBakery: toLegacy(perms.kitchen_checkin),
    purchasingReport: toLegacy(perms.purchasing),
    historyLogs: toLegacy(perms.history_edit),
    historyChecklist: toLegacy(perms.history_checkin),
    historyWaste: toLegacy(perms.bar_coffeeWaste),
    historyReceiving: toLegacy(perms.history_receiving),
    historyBakery: toLegacy(perms.history_bakery),
    manageIngredients: perms.bar_stock === 'edit' || perms.kitchen_stock === 'edit' ? 'Edit' : 'Hidden',
    adminTools: toLegacy(perms.userSettings),
    ProdCalc: toLegacy(perms.prodcalc || 'hidden'),
  };
};

export const findRoleTemplate = (
  roleTemplates: Record<string, any> | undefined | null,
  role: string | undefined | null
): UserPermissions | undefined => {
  if (!roleTemplates || !role) return undefined;
  if (roleTemplates[role]) return roleTemplates[role];
  const target = role.trim().toLowerCase();
  const matchedKey = Object.keys(roleTemplates).find((k) => k.trim().toLowerCase() === target);
  return matchedKey ? roleTemplates[matchedKey] : undefined;
};

export const DEFAULT_ROLE_TEMPLATE_KEYS = [
  'Admin',
  'Co-founder',
  'Owner',
  'Branch Manager',
  'Senior Baker',
  'Head Baker',
  'Barista',
  'Barista Assistance',
  'Cashier',
  'Staff',
  'Cleaner',
] as const;

/**
 * Ensures every role template in a saved map is hydrated with any newly added
 * permission keys (with safe backward-compatible role defaults), without resetting
 * existing permissions already configured by an administrator.
 */
export const normalizeRoleTemplatesMap = (
  rawTemplates: Record<string, any> | undefined | null,
  includeBaseRoles = true
): RoleTemplateMap => {
  const normalized: RoleTemplateMap = {};
  if (includeBaseRoles) {
    DEFAULT_ROLE_TEMPLATE_KEYS.forEach((roleName) => {
      normalized[roleName] = applyRoleDefaults(roleName);
    });
  }
  if (rawTemplates && typeof rawTemplates === 'object') {
    Object.entries(rawTemplates).forEach(([roleKey, tplVal]) => {
      if (!roleKey || typeof tplVal !== 'object' || tplVal === null) return;
      normalized[roleKey] = normalizePermissions(tplVal, roleKey);
    });
  }
  return normalized;
};

export const getCachedRoleTemplates = (branch?: string): Record<string, any> => {
  if (typeof window === 'undefined') return {};
  try {
    const keys = [
      branch ? `role_permissions_templates_${branch}` : null,
      'role_permissions_templates_GLOBAL',
      'role_permissions_templates',
    ].filter(Boolean) as string[];
    for (const k of keys) {
      const raw = localStorage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return normalizeRoleTemplatesMap(parsed, false);
        }
      }
    }
  } catch {}
  return {};
};

const LEGACY_KEY_MAP: Record<string, PagePermKey> = {
  dashboardBar: 'dashboard',
  dashboardBakery: 'dashboard',
  stockTableBar: 'bar_stock',
  stockTableBakery: 'kitchen_stock',
  barReceiving: 'bar_receiving',
  bakeryReceiving: 'kitchen_receiving',
  dailyStockCountBar: 'bar_stockcount',
  dailyStockCountBakery: 'kitchen_stockcount',
  checklistsBar: 'bar_checkin',
  checklistsBakery: 'kitchen_checkin',
  purchasingReport: 'purchasing',
  historyLogs: 'history_edit',
  historyChecklist: 'history_checkin',
  historyWaste: 'bar_coffeeWaste',
  historyReceiving: 'history_receiving',
  historyBakery: 'history_bakery',
  adminTools: 'userSettings',
  ProdCalc: 'prodcalc',
  prodCalc: 'prodcalc',
  dailyRecord: 'dailySales',
  SOP: 'sop',
  PaySnap: 'paysnap',
};

export interface PermissionUserLike {
  name?: string;
  role?: string | any;
  branch?: string;
  permissions?: any;
}

export const resolveEffectivePermissions = (
  user: PermissionUserLike | null | undefined,
  roleTemplates?: Record<string, any> | null
): UserPermissions => {
  if (!user) return applyRoleDefaults('Staff');
  const templates = roleTemplates && Object.keys(roleTemplates).length > 0
    ? roleTemplates
    : getCachedRoleTemplates(user.branch);
  const roleTemplate = findRoleTemplate(templates, String(user.role || ''));
  return normalizePermissions(user.permissions, String(user.role || ''), roleTemplate);
};

export const getPermissionLevel = (
  user: PermissionUserLike | null | undefined,
  key: PagePermKey | string,
  roleTemplates?: Record<string, any> | null
): PagePermission => {
  if (!user) return 'hidden';
  const canonicalKey = (LEGACY_KEY_MAP[key] || key) as PagePermKey;
  const effective = resolveEffectivePermissions(user, roleTemplates);
  return toLevel(effective[canonicalKey], 'hidden');
};

export const canViewPage = (
  user: PermissionUserLike | null | undefined,
  key: PagePermKey | string,
  roleTemplates?: Record<string, any> | null
): boolean => {
  return getPermissionLevel(user, key, roleTemplates) !== 'hidden';
};

export const canEditPage = (
  user: PermissionUserLike | null | undefined,
  key: PagePermKey | string,
  roleTemplates?: Record<string, any> | null
): boolean => {
  return getPermissionLevel(user, key, roleTemplates) === 'edit';
};

export const isReadOnlyPage = (
  user: PermissionUserLike | null | undefined,
  key: PagePermKey | string,
  roleTemplates?: Record<string, any> | null
): boolean => {
  return getPermissionLevel(user, key, roleTemplates) !== 'edit';
};

export const canEditDateRangePerm = (
  user: PermissionUserLike | null | undefined,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!user) return false;
  return !!resolveEffectivePermissions(user, roleTemplates).canEditDateRange;
};

export const TAB_TO_PERMISSION: Record<string, PagePermKey> = {
  home: 'dashboard',
  dashboard: 'dashboard',
  leaveDashboard: 'leaveDashboard',
  personnelLeave: 'personnelLeave',
  leaveHistory: 'leaveHistory',
  dailySales: 'dailySales',
  dailyBakery: 'dailyBakery',
  barStock: 'bar_stock',
  barReceiving: 'bar_receiving',
  barDailyCount: 'bar_stockcount',
  barWasteLog: 'bar_waste',
  barChecklist: 'bar_checkin',
  barWaste: 'bar_coffeeWaste',
  bakeryStock: 'kitchen_stock',
  bakeryReceiving: 'kitchen_receiving',
  bakeryDailyCount: 'kitchen_stockcount',
  bakeryWasteLog: 'kitchen_waste',
  bakeryChecklist: 'kitchen_checkin',
  bakeryPlan: 'bakeryPlan',
  bakeryPlan_production: 'bakeryPlan_production',
  bakeryPlan_sales: 'bakeryPlan_sales',
  barPurchasing: 'purchasing',
  orderedItems: 'orderedItems',
  rndReport: 'rndReport',
  maintenanceReport: 'maintenanceReport',
  logs: 'history_edit',
  checklistHistory: 'history_checkin',
  stockSubmitHistory: 'history_stock',
  receivingHistory: 'history_receiving',
  bakeryPlanHistory: 'history_bakery',
  userSettings: 'userSettings',
  prodcalc: 'prodcalc',
  prodcalc_ingredients: 'prodcalc_ingredients',
  prodcalc_recipes: 'prodcalc_recipes',
  prodcalc_reports: 'prodcalc_reports',
  hellocrenn: 'hellocrenn',
  hellocrenn_dashboard: 'hellocrenn_dashboard',
  hellocrenn_scan: 'hellocrenn_scan',
  hellocrenn_history: 'hellocrenn_history',
  hellocrenn_corrections: 'hellocrenn_corrections',
  hellocrenn_corrections_requests: 'hellocrenn_corrections_requests',
  hellocrenn_corrections_devices: 'hellocrenn_corrections_devices',
  hellocrenn_corrections_audit: 'hellocrenn_corrections_audit',
  hellocrenn_shifts: 'hellocrenn_shifts',
  hellocrenn_shifts_templates: 'hellocrenn_shifts_templates',
  hellocrenn_shifts_employees: 'hellocrenn_shifts_employees',
  hellocrenn_shifts_holidays: 'hellocrenn_shifts_holidays',
  hellocrenn_settings: 'hellocrenn_settings',
  leaveportal: 'leaveportal',
  sop: 'sop',
  paysnap: 'paysnap',
  paysnap_runs: 'paysnap_runs',
  paysnap_compensation: 'paysnap_compensation',
  paysnap_rules: 'paysnap_rules',
};

export const canAccessTab = (
  user: PermissionUserLike | null | undefined,
  tab: string,
  roleTemplates?: Record<string, any> | null
): boolean => {
  if (!user) return false;
  if (tab === 'leaveRequest') {
    return (
      canEditPage(user, 'personnelLeave', roleTemplates) ||
      canEditPage(user, 'leaveDashboard', roleTemplates)
    );
  }
  if (tab === 'bakeryPlan') {
    return (
      canViewPage(user, 'bakeryPlan', roleTemplates) &&
      (canViewPage(user, 'bakeryPlan_production', roleTemplates) ||
        canViewPage(user, 'bakeryPlan_sales', roleTemplates))
    );
  }
  const permKey = TAB_TO_PERMISSION[tab];
  if (!permKey) return true;
  return canViewPage(user, permKey, roleTemplates);
};

const ROUTE_PRIORITY: string[] = [
  'home',
  'barStock',
  'bakeryStock',
  'barDailyCount',
  'bakeryDailyCount',
  'barReceiving',
  'bakeryReceiving',
  'barChecklist',
  'bakeryChecklist',
  'dailySales',
  'dailyBakery',
  'bakeryPlan',
  'barPurchasing',
  'orderedItems',
  'barWasteLog',
  'bakeryWasteLog',
  'barWaste',
  'maintenanceReport',
  'logs',
  'stockSubmitHistory',
  'receivingHistory',
  'checklistHistory',
  'bakeryPlanHistory',
  'userSettings',
];

export const getFirstAccessibleRoute = (
  user: PermissionUserLike | null | undefined,
  roleTemplates?: Record<string, any> | null
): string => {
  if (!user) return 'home';
  for (const tab of ROUTE_PRIORITY) {
    if (canAccessTab(user, tab, roleTemplates)) {
      return tab;
    }
  }
  return 'home';
};
