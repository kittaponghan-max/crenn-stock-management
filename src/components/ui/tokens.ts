/**
 * CRENN Cafe Management - Design Standard Tokens (v2.0)
 * Theme: Luminous Vapour Grey + Cashmere Stone (synced with src/index.css @theme)
 * Central source of truth for typography, colors, and component presets.
 * Rule: All pages, modals, reports, and Sub-apps MUST reference these semantic tokens
 * (or Tailwind `brand-*` / `vapour-*` / `status-*` utilities) instead of hardcoded hex values.
 */

export const CRENN_FONTS = {
  sans: "'Plus Jakarta Sans', 'Prompt', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
} as const;

/** @deprecated Prefer CSS variables / Tailwind `brand-*` classes from src/index.css. Keys retained for canvas/export compatibility. */
export const CRENN_COLORS = {
  primaryDark: '#3A3D40',
  primaryDarkHover: '#2C2F32',
  primaryTeal: '#5F5A54',
  primaryTealHover: '#534E48',
  primaryTealBorder: '#7A746E',
  mutedTeal: '#707378',
  mintBg: '#F3F1EE',
  mintGradientTo: '#F8F7F5',
  border: '#E6E5E2',
  surfaceSubtle: '#FBFAF9',
  surfaceMuted: '#F7F7F5',
  surfaceHover: '#F8F7F5',
  pageBg: '#F7F7F5',
  textPrimary: '#3A3D40',
  textHeading: '#202326',
} as const;

export const STANDARD_CLASSES = {
  // 1. Header Banner - Main Dashboard Pages
  headerMainCard:
    'bg-gradient-to-r from-white to-brand-surface-alt rounded-2xl p-4 md:p-5 shadow-xs border border-brand-border',
  headerMainIconBox:
    'w-11 h-11 md:w-12 md:h-12 rounded-2xl bg-white text-brand-accent-text flex items-center justify-center border border-brand-border shrink-0 shadow-xs',
  headerMainTitle:
    'text-xl sm:text-2xl lg:text-3xl font-black text-brand-dark tracking-tight',
  headerMainSubtitle:
    'text-xs md:text-sm text-brand-muted font-medium mt-1 leading-relaxed',
  headerMainControlText:
    'text-[12px] md:text-[11px] font-semibold',

  // 2. Header Banner - Sub Pages & Reports
  headerSubCard:
    'bg-white rounded-2xl border border-brand-border p-4 sm:p-5 shadow-[0_2px_8px_rgba(var(--brand-accent-rgb),0.10)]',
  headerSubBackBtn:
    'w-[38px] h-[38px] md:w-[32px] md:h-[32px] rounded-[8px] bg-white border border-brand-border flex items-center justify-center text-brand-accent-text hover:bg-brand-tint transition-colors cursor-pointer shrink-0 shadow-2xs',
  headerSubIconBox:
    'w-9 h-9 rounded-[10px] bg-brand-tint flex items-center justify-center text-brand-accent-text border border-brand-border/50 shadow-xs shrink-0',
  headerSubTitle:
    'text-[14px] md:text-[15px] font-[700] text-brand-dark tracking-tight leading-snug',
  headerSubBadge:
    'text-[10px] md:text-[11px] font-[600] text-brand-accent-text bg-brand-tint px-[7px] py-[2px] rounded-[5px] border border-brand-border whitespace-nowrap',
  headerSubSubtitle:
    'text-[10px] md:text-[11px] text-brand-muted mt-0.5 leading-relaxed',
  headerDivider:
    'h-[1px] bg-brand-canvas my-3 w-full',

  // 3. Tables (CRENN Table Standard v2.0 — Vapour Grey)
  tableCard:
    'bg-white rounded-xl border border-brand-border overflow-hidden shadow-[0_2px_8px_rgba(var(--brand-accent-rgb),0.10)]',
  tableHeadPrimaryRow:
    'bg-brand-dark text-white text-[10px] md:text-[11px] font-semibold tracking-wide border-b border-brand-dark-hover',
  tableHeadSubRow:
    'bg-brand-accent-dark text-white text-[9.5px] md:text-[10.5px] font-semibold border-b border-brand-dark',
  tableHeadCell:
    'py-2.5 px-3 border-r border-brand-accent-dark/70 last:border-r-0 align-middle whitespace-nowrap',
  tableHeadCellCompact:
    'py-2 px-2 border-r border-brand-accent-dark/70 last:border-r-0 align-middle whitespace-nowrap text-[9.5px] md:text-[10.5px]',
  tableBody:
    'divide-y divide-brand-border-light text-[9px] md:text-[10px] text-brand-dark leading-[1.45]',
  tableRow:
    'hover:bg-brand-surface-alt transition-colors',
  tableCell:
    'py-2.5 px-3 align-middle text-[9px] md:text-[10px]',
  tableCellCompact:
    'py-2 px-2 align-middle text-[9.5px] md:text-[10.5px]',
  tableBadge:
    'inline-flex items-center whitespace-nowrap shrink-0 text-[9px] md:text-[10px] font-semibold px-2 py-0.5 rounded-[6px] border',
  tableActionBtn:
    'h-[28px] md:h-[26px] px-2 rounded-[6px] border text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors',
  tableInput:
    'h-[26px] md:h-[28px] px-2 rounded-[7px] bg-brand-surface-subtle border border-brand-border text-[9.5px] md:text-[10.5px] text-brand-dark outline-none focus:border-brand-accent',

  // 4. Dropdown List
  dropdownTrigger:
    'flex items-center justify-between gap-1.5 bg-white border border-brand-border rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-medium text-brand-dark transition-colors shadow-2xs cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40',
  dropdownTriggerOpen:
    'border-brand-accent bg-brand-tint',
  dropdownMenu:
    'bg-white border border-brand-border rounded-xl shadow-lg max-h-[280px] overflow-y-auto z-50 p-1 scrollbar-thin',
  dropdownItem:
    'w-full flex items-center justify-between px-2.5 py-2 md:py-1.5 rounded-[6px] text-[10px] md:text-[11px] transition-colors cursor-pointer text-left',
  dropdownItemActive:
    'bg-brand-tint text-brand-accent-text font-semibold',
  dropdownItemInactive:
    'text-brand-dark hover:bg-brand-tint hover:text-brand-accent-text',

  // 5. Save Button
  saveButtonBase:
    'flex items-center justify-center gap-1.5 text-white text-[10px] md:text-[11px] font-[600] rounded-[8px] px-3.5 py-[6px] h-[38px] md:h-[32px] transition-all shadow-xs disabled:opacity-50 cursor-pointer whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/50',

  // 6. Export Button
  exportButtonTrigger:
    'flex items-center justify-center gap-1 bg-white border border-brand-border hover:bg-brand-canvas text-brand-dark text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed',

  // 7. Date Filter
  dateInput:
    'bg-white border border-brand-border rounded-[8px] px-2.5 py-1 h-[38px] md:h-[32px] text-[10px] md:text-[11px] text-brand-dark focus:outline-none focus:border-brand-accent tabular-nums',
  dateTabGroup:
    'inline-flex items-center gap-0.5 bg-brand-canvas p-0.5 rounded-[8px] border border-brand-border',
  dateTabActive:
    'px-2.5 py-1.5 md:py-1 min-h-[34px] md:min-h-0 rounded-[6px] text-[10px] md:text-[11px] font-[600] bg-brand-accent-text text-white shadow-xs cursor-pointer transition-colors whitespace-nowrap',
  dateTabInactive:
    'px-2.5 py-1.5 md:py-1 min-h-[34px] md:min-h-0 rounded-[6px] text-[10px] md:text-[11px] font-[600] text-brand-dark hover:bg-white cursor-pointer transition-colors whitespace-nowrap',
  periodArrowBtn:
    'w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] bg-white border border-brand-border hover:bg-brand-tint text-brand-accent-text flex items-center justify-center transition-colors cursor-pointer shadow-2xs shrink-0',
  periodBadge:
    'h-[36px] md:h-[30px] inline-flex items-center text-[10px] md:text-[11px] font-[600] text-brand-dark bg-brand-tint px-3 rounded-[8px] border border-brand-border/40 whitespace-nowrap shadow-2xs tabular-nums',
} as const;
