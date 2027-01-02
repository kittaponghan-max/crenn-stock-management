import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  ChevronDown,
  ChevronRight,
  Coffee,
  Loader2,
  Receipt,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { sendDiscordNotification } from '../../lib/discordNotify';
import { BranchGeofenceConfig } from '../../types/hellocrenn';
import { fetchBranchAttendanceState } from '../../utils/attendanceSecurity';
import { PagePermission } from '../../utils/permissions';
import {
  PaySnapEmployeeDirectoryRow,
  PaySnapEmployeeProfile,
  PaySnapItem,
  PaySnapRule,
  PaySnapRun,
  createDefaultPaySnapRule,
  fetchPaySnapProfiles,
  fetchPaySnapRule,
  fetchPaySnapRuns,
  formatTHB,
  savePaySnapProfiles,
  savePaySnapRule,
  savePaySnapRunWithItems,
} from '../../utils/paysnap';
import { PaySnapRunsView } from './PaySnapRunsView';
import { PaySnapSlipsView } from './PaySnapSlipsView';
import { PaySnapCompensationView } from './PaySnapCompensationView';
import { PaySnapRulesView } from './PaySnapRulesView';

export type PaySnapTab = 'runs' | 'slips' | 'compensation' | 'rules';

interface PaySnapAppProps {
  currentUser: {
    name: string;
    role: string;
    branch: string;
    permissions?: any;
  };
  onSwitchToCafe: () => void;
  onSwitchToProdCalc?: () => void;
  onSwitchToHelloCrenn?: () => void;
  onSwitchToLeavePortal?: () => void;
  onSwitchToSop?: () => void;
  onOpenSettings?: () => void;
  onLogout: () => void;
  isReadOnly?: boolean;
  tabPermissions?: {
    runs: PagePermission;
    compensation: PagePermission;
    rules: PagePermission;
  };
}

export function PaySnapApp({
  currentUser,
  onSwitchToCafe,
  onSwitchToProdCalc,
  onSwitchToHelloCrenn,
  onSwitchToLeavePortal,
  onSwitchToSop,
  onOpenSettings,
  onLogout,
  isReadOnly = false,
  tabPermissions,
}: PaySnapAppProps) {
  const effectivePerms = {
    runs: tabPermissions?.runs ?? 'edit',
    compensation: tabPermissions?.compensation ?? 'edit',
    rules: tabPermissions?.rules ?? 'edit',
  };

  const firstVisibleTab = (): PaySnapTab =>
    effectivePerms.runs !== 'hidden'
      ? 'runs'
      : effectivePerms.compensation !== 'hidden'
        ? 'compensation'
        : 'rules';

  const [currentTab, setCurrentTab] = useState<PaySnapTab>(firstVisibleTab);
  const [dbStatus, setDbStatus] = useState<'connected' | 'checking' | 'offline'>(
    supabase ? 'checking' : 'offline'
  );
  const [sqlReady, setSqlReady] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);

  const [rule, setRule] = useState<PaySnapRule>(() => createDefaultPaySnapRule(currentUser.branch));
  const [profiles, setProfiles] = useState<PaySnapEmployeeProfile[]>([]);
  const [employees, setEmployees] = useState<PaySnapEmployeeDirectoryRow[]>([]);
  const [runs, setRuns] = useState<PaySnapRun[]>([]);
  const [geofenceConfig, setGeofenceConfig] = useState<BranchGeofenceConfig | null>(null);

  // Unsaved changes navigation guard (§13)
  const [dirtyMap, setDirtyMap] = useState<Record<PaySnapTab, boolean>>({
    runs: false,
    slips: false,
    compensation: false,
    rules: false,
  });
  const [pendingNav, setPendingNav] = useState<(() => void) | null>(null);
  const [slipTarget, setSlipTarget] = useState<{
    periodKey: string;
    employeeName: string;
  } | null>(null);

  const isAnyDirty = dirtyMap.runs || dirtyMap.slips || dirtyMap.compensation || dirtyMap.rules;

  const guardNavigate = useCallback(
    (action: () => void) => {
      if (isAnyDirty) {
        setPendingNav(() => action);
      } else {
        action();
      }
    },
    [isAnyDirty]
  );

  const setTabDirty = useCallback((tab: PaySnapTab, dirty: boolean) => {
    setDirtyMap((prev) => (prev[tab] === dirty ? prev : { ...prev, [tab]: dirty }));
  }, []);

  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    if (userMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [userMenuOpen]);

  const openSlipForEmployee = useCallback(
    (periodKey: string, employeeName: string) => {
      guardNavigate(() => {
        setSlipTarget({ periodKey, employeeName });
        setCurrentTab('slips');
      });
    },
    [guardNavigate]
  );

  // Ensure current tab stays visible if permissions change
  useEffect(() => {
    const isVisible =
      currentTab === 'slips'
        ? effectivePerms.runs !== 'hidden'
        : effectivePerms[currentTab] !== 'hidden';
    if (!isVisible) {
      setCurrentTab(firstVisibleTab());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePerms.runs, effectivePerms.compensation, effectivePerms.rules]);

  // Load initial branch data
  useEffect(() => {
    let mounted = true;
    const loadAll = async () => {
      setLoading(true);
      setDbStatus(supabase ? 'checking' : 'offline');

      const [ruleRes, profRes, runsRes, attState] = await Promise.all([
        fetchPaySnapRule(currentUser.branch),
        fetchPaySnapProfiles(currentUser.branch),
        fetchPaySnapRuns(currentUser.branch),
        fetchBranchAttendanceState(currentUser.branch).catch(() => null),
      ]);

      let empList: PaySnapEmployeeDirectoryRow[] = [];
      if (supabase) {
        const { data } = await supabase
          .from('app_users')
          .select('id, name, role, branch, employment_status, start_date, birth_date')
          .eq('branch', currentUser.branch)
          .order('name', { ascending: true });
        if (Array.isArray(data)) {
          empList = data.map((u: any) => ({
            id: u.id,
            name: u.name,
            role: u.role || 'Staff',
            branch: u.branch || currentUser.branch,
            employmentStatus: u.employment_status || 'Full Time',
            startDate: u.start_date ? String(u.start_date).slice(0, 10) : undefined,
            birthDate: u.birth_date ? String(u.birth_date).slice(0, 10) : undefined,
          }));
        }
      }
      if (empList.length === 0) {
        try {
          const localUsers = JSON.parse(localStorage.getItem('appUsers') || '[]');
          if (Array.isArray(localUsers)) {
            empList = localUsers
              .filter((u: any) => !u.branch || u.branch === currentUser.branch)
              .map((u: any) => ({
                id: u.id,
                name: u.name,
                role: u.role || 'Staff',
                branch: u.branch || currentUser.branch,
                employmentStatus: u.employmentStatus || u.employment_status || 'Full Time',
                startDate: (u.startDate || u.start_date || '').slice(0, 10) || undefined,
              }));
          }
        } catch {
          // ignore
        }
      }

      if (!mounted) return;
      setRule(ruleRes.rule);
      setProfiles(profRes.profiles);
      setRuns(runsRes.runs);
      setEmployees(empList);
      setGeofenceConfig(attState?.geofenceConfig ?? null);
      setSqlReady(ruleRes.sqlReady && profRes.sqlReady && runsRes.sqlReady);
      setDbStatus(supabase ? 'connected' : 'offline');
      setLoading(false);
    };

    loadAll();
    return () => {
      mounted = false;
    };
  }, [currentUser.branch]);

  const handleSaveRule = async (nextRule: PaySnapRule) => {
    const res = await savePaySnapRule(nextRule, currentUser.name);
    setRule(res.rule);
    if (res.sqlMissing) setSqlReady(false);
    if (res.savedToDb) {
      setSqlReady(true);
      sendDiscordNotification(
        `💰 **PaySnap: อัปเดตกฎการคำนวณเงินเดือน**\nสาขา: **${currentUser.branch}**\nผู้บันทึก: ${currentUser.name}\nรอบจ่าย: ${nextRule.cycleType === 'semi_monthly' ? 'รายปักษ์' : `รายเดือน (ตัดรอบวันที่ ${nextRule.cutoffDay >= 29 ? 'สิ้นเดือน' : nextRule.cutoffDay})`}\nเกณฑ์สาย: ${nextRule.lateDeductionMode} | ประกันสังคม: ${nextRule.ssoEnabled ? `${nextRule.ssoRatePct}% (สูงสุด ${nextRule.ssoMaxAmount}฿)` : 'ปิด'}`,
        'notifyOnPaySnapSettings'
      ).catch(() => {});
    }
    return res;
  };

  const handleSaveProfiles = async (nextProfiles: PaySnapEmployeeProfile[]) => {
    const res = await savePaySnapProfiles(currentUser.branch, nextProfiles, currentUser.name);
    setProfiles(nextProfiles);
    if (res.sqlMissing) setSqlReady(false);
    if (res.savedToDb) {
      setSqlReady(true);
      sendDiscordNotification(
        `👥 **PaySnap: อัปเดตฐานเงินเดือนพนักงาน**\nสาขา: **${currentUser.branch}**\nผู้บันทึก: ${currentUser.name}\nจำนวนรายการที่อัปเดต: ${nextProfiles.length} คน`,
        'notifyOnPaySnapSettings'
      ).catch(() => {});
    }
    return res;
  };

  const handleSaveRun = async (
    nextRun: PaySnapRun,
    nextItems: PaySnapItem[],
    notifyEvent?: 'locked' | 'paid'
  ) => {
    const res = await savePaySnapRunWithItems(nextRun, nextItems, currentUser.name);
    if (res.sqlMissing) setSqlReady(false);
    if (res.savedToDb) setSqlReady(true);
    setRuns((prev) => {
      const filtered = prev.filter((r) => r.periodKey !== res.run.periodKey && r.id !== res.run.id);
      return [res.run, ...filtered].sort((a, b) => b.periodStart.localeCompare(a.periodStart));
    });

    if (notifyEvent === 'locked' || notifyEvent === 'paid') {
      const title =
        notifyEvent === 'paid'
          ? '✅ **PaySnap: ยืนยันการจ่ายเงินเดือนแล้ว**'
          : '🔒 **PaySnap: ล็อกรอบคำนวณเงินเดือนแล้ว**';
      sendDiscordNotification(
        `${title}\nสาขา: **${currentUser.branch}**\nรอบจ่าย: ${res.run.periodLabel}\nจำนวนพนักงาน: ${res.run.totalEmployees} คน\nยอดสุทธิรวม: **${formatTHB(res.run.totalNet)} บาท**\nผู้ดำเนินการ: ${currentUser.name}`,
        'notifyOnPaySnapRun'
      ).catch(() => {});
    }
    return res;
  };

  const branchLabel =
    currentUser.branch === 'Rayong'
      ? 'สาขาระยอง (Rayong)'
      : currentUser.branch === 'Bangkok'
        ? 'สาขากรุงเทพฯ (Bangkok)'
        : currentUser.branch;

  const userInitial = (currentUser.name || 'U').charAt(0).toUpperCase();

  const navItems: Array<{
    id: PaySnapTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  }> = [
    ...(effectivePerms.runs !== 'hidden'
      ? [
          {
            id: 'runs' as const,
            label: 'คำนวณรอบจ่าย',
            mobileLabel: 'รอบจ่าย',
            icon: Calculator,
          },
          {
            id: 'slips' as const,
            label: 'สลิปเงินเดือน',
            mobileLabel: 'สลิป',
            icon: Receipt,
          },
        ]
      : []),
    ...(effectivePerms.compensation !== 'hidden'
      ? [
          {
            id: 'compensation' as const,
            label: 'ฐานเงินเดือน',
            mobileLabel: 'ฐานเงินเดือน',
            icon: Users,
          },
        ]
      : []),
    ...(effectivePerms.rules !== 'hidden'
      ? [
          {
            id: 'rules' as const,
            label: 'กฎ & รอบตัด',
            mobileLabel: 'กฎการหัก',
            icon: SlidersHorizontal,
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-brand-canvas text-brand-dark font-sans pb-28 overflow-x-clip print:bg-white print:pb-0">
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* ROW 1: Sticky CRENN Top Bar */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-brand-border shadow-xs print:hidden">
        <div className="max-w-md md:max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => guardNavigate(() => setCurrentTab(firstVisibleTab()))}
              className="text-left focus:outline-none cursor-pointer"
            >
              <div className="text-[19px] font-bold tracking-[0.18em] text-brand-dark leading-none">
                CRENN
              </div>
              <div className="text-[9.5px] font-semibold tracking-[0.14em] text-brand-muted uppercase mt-1 leading-none">
                PaySnap · Payroll
              </div>
            </button>
          </div>

          {/* Center Icon-above-Label Tabs (md+) */}
          <nav className="hidden md:flex items-center gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => guardNavigate(() => setCurrentTab(item.id))}
                  className={`px-3 py-1.5 rounded-xl flex flex-col items-center gap-0.5 transition-all cursor-pointer whitespace-nowrap relative ${
                    isActive
                      ? 'bg-brand-tint text-brand-dark font-bold'
                      : 'text-brand-muted hover:bg-brand-canvas hover:text-brand-dark'
                  }`}
                >
                  <Icon size={17} strokeWidth={isActive ? 2 : 1.5} />
                  <span className="text-[10px] leading-tight">{item.label}</span>
                  {dirtyMap[item.id] && (
                    <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right User Menu */}
          <div className="relative" ref={userMenuRef}>
            <button
              type="button"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full bg-brand-canvas hover:bg-brand-tint border border-brand-border transition cursor-pointer"
            >
              <span className="w-8 h-8 rounded-full bg-brand-accent-text text-white font-bold text-[12px] flex items-center justify-center shrink-0">
                {userInitial}
              </span>
              <div className="hidden sm:block text-left leading-tight">
                <div className="text-[11px] font-bold text-brand-dark truncate max-w-[100px]">
                  {currentUser.name}
                </div>
                <div className="text-[9.5px] text-brand-muted truncate max-w-[100px]">
                  {currentUser.role}
                </div>
              </div>
              <ChevronDown size={14} className="text-brand-muted" />
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 bg-white rounded-2xl border border-brand-border shadow-xl py-2 z-50 text-[11.5px]">
                <div className="px-4 py-2 border-b border-brand-tint">
                  <div className="font-bold text-brand-dark">{currentUser.name}</div>
                  <div className="text-[10px] text-brand-muted">{branchLabel}</div>
                </div>
                {onOpenSettings && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        guardNavigate(onOpenSettings);
                      }}
                      className="w-full px-4 py-2 flex items-center justify-between hover:bg-brand-canvas text-brand-dark cursor-pointer"
                    >
                      <span>⚙️ ตั้งค่า / Settings</span>
                      <ChevronRight size={14} className="text-brand-muted" />
                    </button>
                    <div className="my-1 border-t border-brand-tint" />
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    guardNavigate(onSwitchToCafe);
                  }}
                  className="w-full px-4 py-2 flex items-center justify-between hover:bg-brand-canvas text-brand-dark cursor-pointer"
                >
                  <span>☕ Cafe Management</span>
                  <ChevronRight size={14} className="text-brand-muted" />
                </button>
                {onSwitchToHelloCrenn && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      guardNavigate(onSwitchToHelloCrenn);
                    }}
                    className="w-full px-4 py-2 flex items-center justify-between hover:bg-brand-canvas text-brand-dark cursor-pointer"
                  >
                    <span>📍 Hello, Crenn</span>
                    <ChevronRight size={14} className="text-brand-muted" />
                  </button>
                )}
                {onSwitchToLeavePortal && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      guardNavigate(onSwitchToLeavePortal);
                    }}
                    className="w-full px-4 py-2 flex items-center justify-between hover:bg-brand-canvas text-brand-dark cursor-pointer"
                  >
                    <span>🗓️ Leave Portal</span>
                    <ChevronRight size={14} className="text-brand-muted" />
                  </button>
                )}
                {onSwitchToProdCalc && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      guardNavigate(onSwitchToProdCalc);
                    }}
                    className="w-full px-4 py-2 flex items-center justify-between hover:bg-brand-canvas text-brand-dark cursor-pointer"
                  >
                    <span>🧮 ProdCalc</span>
                    <ChevronRight size={14} className="text-brand-muted" />
                  </button>
                )}
                {onSwitchToSop && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      guardNavigate(onSwitchToSop);
                    }}
                    className="w-full px-4 py-2 flex items-center justify-between hover:bg-brand-canvas text-brand-dark cursor-pointer"
                  >
                    <span>📋 SOP</span>
                    <ChevronRight size={14} className="text-brand-muted" />
                  </button>
                )}
                <div className="my-1 border-t border-brand-tint" />
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    guardNavigate(onLogout);
                  }}
                  className="w-full px-4 py-2 text-left text-rose-600 hover:bg-rose-50 font-semibold cursor-pointer"
                >
                  ออกจากระบบ (Logout)
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* ROW 2: App Switcher Pill Bar + Supabase Status */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="w-full bg-white/80 backdrop-blur-xs border-b border-brand-border shadow-xs px-4 md:px-6 lg:px-8 py-2 print:hidden">
        <div className="max-w-md md:max-w-4xl lg:max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs min-h-[32px]">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => guardNavigate(onSwitchToCafe)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-canvas hover:bg-brand-tint border border-brand-border text-brand-dark transition-colors text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Coffee size={13} className="text-brand-accent-text" />
              <span>Cafe Management</span>
            </button>
            {onSwitchToProdCalc && (
              <button
                type="button"
                onClick={() => guardNavigate(onSwitchToProdCalc)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-status-info-bg hover:bg-brand-tint-hover border border-status-info text-brand-dark transition-colors text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <span className="text-sm">🧮</span>
                <span>ProdCalc</span>
              </button>
            )}
            {onSwitchToHelloCrenn && (
              <button
                type="button"
                onClick={() => guardNavigate(onSwitchToHelloCrenn)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-tint hover:bg-brand-tint-hover border border-brand-accent text-brand-dark transition-colors text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <span className="text-sm">📍</span>
                <span>Hello, Crenn</span>
              </button>
            )}
            {onSwitchToLeavePortal && (
              <button
                type="button"
                onClick={() => guardNavigate(onSwitchToLeavePortal)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-surface-alt hover:bg-brand-tint border border-brand-accent text-brand-dark transition-colors text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <span className="text-sm">🗓️</span>
                <span>Leave Portal</span>
              </button>
            )}
            {onSwitchToSop && (
              <button
                type="button"
                onClick={() => guardNavigate(onSwitchToSop)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-surface-alt hover:bg-brand-tint border border-status-info text-brand-dark transition-colors text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <span className="text-sm">📋</span>
                <span>SOP</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-semibold text-[11px] whitespace-nowrap shrink-0 ml-auto">
            {dbStatus === 'connected' && (
              <>
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-status-success opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-status-success shadow-[0_0_6px_var(--color-status-success)]"></span>
                </span>
                <span className="text-emerald-700 whitespace-nowrap">Supabase ● Connected</span>
              </>
            )}
            {dbStatus === 'checking' && (
              <>
                <Loader2 size={12} className="animate-spin text-amber-500 shrink-0" />
                <span className="text-amber-700 whitespace-nowrap">Supabase ● Connecting...</span>
              </>
            )}
            {dbStatus === 'offline' && (
              <>
                <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0"></span>
                <span className="text-rose-700 whitespace-nowrap">Supabase ● Disconnected (Offline)</span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* MAIN CONTAINER */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <main className="max-w-md md:max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-6 lg:px-8 py-5 md:py-8 space-y-4 print:p-0 print:max-w-none print:space-y-0">
        {!sqlReady && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-[11px] text-amber-900 flex items-start gap-2.5 print:hidden">
            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>ยังไม่ได้สร้างตาราง PaySnap บน Supabase:</strong> ขณะนี้ระบบบันทึกชั่วคราวในเบราว์เซอร์ (localStorage) กรุณานำไฟล์{' '}
              <span className="font-bold">setup_paysnap.sql</span> หรือ{' '}
              <span className="font-bold">verify_and_fix_all_supabase.sql</span> ไปกด Run ใน Supabase Dashboard → SQL Editor เพื่อให้ซิงค์ข้อมูลข้ามเครื่องได้สมบูรณ์
            </div>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-brand-border py-16 flex flex-col items-center justify-center gap-2 text-brand-muted">
            <Loader2 size={24} className="animate-spin text-brand-accent-text" />
            <span className="text-[12px] font-medium">กำลังโหลดข้อมูล PaySnap...</span>
          </div>
        ) : (
          <>
            {currentTab === 'runs' && effectivePerms.runs !== 'hidden' && (
              <PaySnapRunsView
                branch={currentUser.branch}
                currentUserName={currentUser.name}
                currentUserRole={currentUser.role}
                rule={rule}
                profiles={profiles}
                runs={runs}
                isReadOnly={isReadOnly || effectivePerms.runs !== 'edit'}
                onSaveRun={handleSaveRun}
                onDirtyChange={(d) => setTabDirty('runs', d)}
                onOpenSlip={openSlipForEmployee}
              />
            )}

            {currentTab === 'slips' && effectivePerms.runs !== 'hidden' && (
              <PaySnapSlipsView
                branch={currentUser.branch}
                rule={rule}
                profiles={profiles}
                runs={runs}
                initialPeriodKey={slipTarget?.periodKey}
                initialEmployeeName={slipTarget?.employeeName}
                onInitialSelectionConsumed={() => setSlipTarget(null)}
              />
            )}

            {currentTab === 'compensation' && effectivePerms.compensation !== 'hidden' && (
              <PaySnapCompensationView
                branch={currentUser.branch}
                employees={employees}
                profiles={profiles}
                defaultWorkingDaysPerMonth={rule.workingDaysPerMonth}
                hoursPerDay={rule.hoursPerDay}
                geofenceConfig={geofenceConfig}
                isReadOnly={isReadOnly || effectivePerms.compensation !== 'edit'}
                onSaveProfiles={handleSaveProfiles}
                onDirtyChange={(d) => setTabDirty('compensation', d)}
              />
            )}

            {currentTab === 'rules' && effectivePerms.rules !== 'hidden' && (
              <PaySnapRulesView
                rule={rule}
                isReadOnly={isReadOnly || effectivePerms.rules !== 'edit'}
                onSaveRule={handleSaveRule}
                onDirtyChange={(d) => setTabDirty('rules', d)}
              />
            )}
          </>
        )}
      </main>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* FLOATING BOTTOM NAVIGATION (All Viewports) */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <nav
        aria-label="เมนูนำทางล่าง PaySnap"
        className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-4 right-4 z-40 print:hidden pointer-events-none select-none"
      >
        <div className="pointer-events-auto relative max-w-md md:max-w-xl mx-auto bg-white/95 border border-brand-border backdrop-blur-md shadow-[0_8px_24px_rgba(var(--brand-shadow-rgb),0.16)] rounded-2xl p-1">
          <div className="flex items-center gap-0.5 md:gap-1 justify-around">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => guardNavigate(() => setCurrentTab(item.id))}
                  className={`relative flex-1 shrink-0 min-w-[68px] md:min-w-0 py-1.5 px-2 rounded-xl text-[10px] flex flex-col items-center gap-0.5 transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-brand-tint text-brand-accent-text font-semibold'
                      : 'text-brand-muted-soft hover:bg-brand-canvas hover:text-brand-accent-text'
                  }`}
                >
                  <Icon size={16} strokeWidth={1.5} />
                  <span className="md:hidden">{item.mobileLabel}</span>
                  <span className="hidden md:inline">{item.label}</span>
                  {dirtyMap[item.id] && (
                    <span className="absolute top-1 right-2 w-1.5 h-1.5 rounded-full bg-amber-400" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Unsaved Changes Navigation Guard Modal (§13) */}
      {pendingNav && (
        <div className="fixed inset-0 z-50 bg-brand-dark-deep/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-brand-border shadow-2xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-[14px] font-bold text-brand-dark flex items-center gap-2">
              <AlertTriangle size={18} className="text-amber-500" />
              <span>มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก</span>
            </h3>
            <p className="text-[11px] text-brand-muted leading-relaxed">
              หากเปลี่ยนหน้าตอนนี้ ข้อมูลที่ยังไม่ได้กดบันทึกจะสูญหาย ต้องการดำเนินการต่อหรือไม่?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingNav(null)}
                className="h-8 px-4 rounded-lg border border-brand-border bg-white hover:bg-brand-canvas text-brand-dark text-[11px] font-semibold cursor-pointer"
              >
                อยู่หน้านี้ต่อ
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingNav;
                  setPendingNav(null);
                  setDirtyMap({ runs: false, slips: false, compensation: false, rules: false });
                  act();
                }}
                className="h-8 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold cursor-pointer"
              >
                ละทิ้งการแก้ไขและออก
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default PaySnapApp;
