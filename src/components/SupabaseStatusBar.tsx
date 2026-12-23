import React from 'react';
import { Loader2 } from 'lucide-react';

export interface SupabaseStatusBarProps {
  dbStatus?: 'connected' | 'checking' | 'offline';
  onSwitchApp?: () => void;
  onSwitchToHelloCrenn?: () => void;
  onSwitchToLeavePortal?: () => void;
  onSwitchToSop?: () => void;
  onSwitchToPaySnap?: () => void;
}

export const SupabaseStatusBar: React.FC<SupabaseStatusBarProps> = ({
  dbStatus = 'connected',
  onSwitchApp,
  onSwitchToHelloCrenn,
  onSwitchToLeavePortal,
  onSwitchToSop,
  onSwitchToPaySnap,
}) => {
  return (
    <section className="w-full relative bg-white/80 backdrop-blur-xs border-b border-[#D4E4E3] shadow-xs px-4 md:px-6 lg:px-8 py-2 z-10 shrink-0">
      <div className="max-w-md md:max-w-4xl lg:max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs min-h-[32px]">
        {/* Left: Sub-app Switcher Buttons */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {onSwitchApp && (
            <button
              type="button"
              onClick={onSwitchApp}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EEF6FB] hover:bg-[#DDF0F8] border border-[#5BA4C8] text-[#1E5A7A] transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              title="เปิดแอปพลิเคชัน ProdCalc (คำนวณต้นทุนการผลิต)"
            >
              <span className="text-sm">🧮</span>
              <span>ProdCalc</span>
            </button>
          )}
          {onSwitchToHelloCrenn && (
            <button
              type="button"
              onClick={onSwitchToHelloCrenn}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E8F3F2] hover:bg-[#D8EAE8] border border-[#5A8A88] text-[#2D4A49] transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              title="เปิดแอปพลิเคชัน Hello, Crenn (GPS ลงเวลาเข้า-ออกงานอัตโนมัติ)"
            >
              <span className="text-sm">📍</span>
              <span>Hello, Crenn</span>
            </button>
          )}
          {onSwitchToLeavePortal && (
            <button
              type="button"
              onClick={onSwitchToLeavePortal}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F4FBF9] hover:bg-[#E1F3EE] border border-[#3D7A6E] text-[#1F4E45] transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              title="เปิดแอปพลิเคชัน Leave Portal (ระบบบริหารจัดการการลา)"
            >
              <span className="text-sm">🗓️</span>
              <span>Leave Portal</span>
            </button>
          )}
          {onSwitchToSop && (
            <button
              type="button"
              onClick={onSwitchToSop}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F2F7FB] hover:bg-[#E1EEF8] border border-[#5BA4C8] text-[#1E4E6D] transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              title="เปิดแอปพลิเคชัน SOP (คู่มือมาตรฐานการทำงานและรายงาน R&D)"
            >
              <span className="text-sm">📋</span>
              <span>SOP</span>
            </button>
          )}
          {onSwitchToPaySnap && (
            <button
              type="button"
              onClick={onSwitchToPaySnap}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF8EE] hover:bg-[#F7EDD4] border border-[#C99B3B] text-[#785610] transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              title="เปิดแอปพลิเคชัน PaySnap (คำนวณเงินเดือน)"
            >
              <span className="text-sm">💰</span>
              <span>PaySnap</span>
            </button>
          )}
        </div>

        {/* Right: Supabase Status indicator */}
        <div className="flex items-center gap-1.5 font-semibold text-[11px] whitespace-nowrap shrink-0 ml-auto">
          {dbStatus === 'connected' && (
            <>
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#22C55E] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#22C55E] shadow-[0_0_6px_#22C55E]"></span>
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
  );
};

export default SupabaseStatusBar;
