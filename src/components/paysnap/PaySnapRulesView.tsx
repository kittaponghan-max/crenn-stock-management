import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  Clock,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserX,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  PaySnapLateDeductionMode,
  PaySnapLateTier,
  PaySnapRule,
  formatTHB,
} from '../../utils/paysnap';
import { LEAVE_TYPE_ORDER, LEAVE_TYPE_STYLES } from '../../utils/leaveTypeStyles';
import { SaveButton, useSaveState } from '../ui/SaveButton';

interface PaySnapRulesViewProps {
  rule: PaySnapRule;
  isReadOnly?: boolean;
  onSaveRule: (nextRule: PaySnapRule) => Promise<{ savedToDb: boolean; sqlMissing?: boolean; error?: string }>;
  onDirtyChange?: (dirty: boolean) => void;
}

const LATE_MODES: Array<{ value: PaySnapLateDeductionMode; label: string; desc: string }> = [
  { value: 'none', label: 'ไม่หักเงิน', desc: 'บันทึกสถิติมาสายอย่างเดียว ไม่หักเงิน' },
  { value: 'per_minute', label: 'หักตามนาที', desc: 'คำนวณตามอัตรา/นาที (อัตโนมัติหรือระบุเอง)' },
  { value: 'tiered', label: 'หักขั้นบันได', desc: 'กำหนดช่วงนาทีและยอดหักเป็นขั้นๆ' },
  { value: 'lose_diligence', label: 'ตัดเบี้ยขยันอย่างเดียว', desc: 'ไม่หักรายนาที แต่ตัดเบี้ยขยันเมื่อสายเกินเกณฑ์' },
  { value: 'both', label: 'หักรายนาที + ตัดเบี้ยขยัน', desc: 'คิดทั้งค่าหักรายนาที และตัดเบี้ยขยันเมื่อเกินเกณฑ์' },
];

export const PaySnapRulesView: React.FC<PaySnapRulesViewProps> = ({
  rule,
  isReadOnly = false,
  onSaveRule,
  onDirtyChange,
}) => {
  const [draft, setDraft] = useState<PaySnapRule>(rule);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );
  const { isDirty, isSaving, justSaved, markDirty, setIsDirty, runSave } = useSaveState({
    enableUnloadGuard: true,
  });

  useEffect(() => {
    setDraft(rule);
    setIsDirty(false);
  }, [rule, setIsDirty]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const update = <K extends keyof PaySnapRule>(key: K, value: PaySnapRule[K]) => {
    if (isReadOnly) return;
    setDraft((prev) => ({ ...prev, [key]: value }));
    markDirty();
    setFeedback(null);
  };

  const updateTier = (idx: number, patch: Partial<PaySnapLateTier>) => {
    if (isReadOnly) return;
    const next = draft.lateTiers.map((t, i) => (i === idx ? { ...t, ...patch } : t));
    update('lateTiers', next);
  };

  const addTier = () => {
    if (isReadOnly) return;
    const last = draft.lateTiers[draft.lateTiers.length - 1];
    const start = last?.maxMinutes != null ? last.maxMinutes + 1 : 61;
    update('lateTiers', [
      ...draft.lateTiers,
      { minMinutes: start, maxMinutes: null, amount: 100, unit: 'per_time' },
    ]);
  };

  const removeTier = (idx: number) => {
    if (isReadOnly) return;
    update(
      'lateTiers',
      draft.lateTiers.filter((_, i) => i !== idx)
    );
  };

  const updateLeaveRule = (
    key: (typeof LEAVE_TYPE_ORDER)[number],
    patch: Partial<PaySnapRule['leavePayRules'][typeof key]>
  ) => {
    if (isReadOnly) return;
    update('leavePayRules', {
      ...draft.leavePayRules,
      [key]: { ...draft.leavePayRules[key], ...patch },
    });
  };

  const handleSave = async () => {
    if (isReadOnly) return;
    setFeedback(null);
    await runSave(async () => {
      const res = await onSaveRule(draft);
      if (res.sqlMissing) {
        setFeedback({
          type: 'warn',
          text: 'บันทึกในเครื่องแล้ว (ยังไม่ได้รัน setup_paysnap.sql บน Supabase)',
        });
      } else if (res.error) {
        setFeedback({ type: 'err', text: `บันทึกไม่สำเร็จ: ${res.error}` });
        throw new Error(res.error);
      } else {
        setFeedback({
          type: 'ok',
          text: res.savedToDb
            ? 'บันทึกกฎการหักและรอบตัดเงินเดือนขึ้น Supabase สำเร็จ'
            : 'บันทึกในเครื่องเรียบร้อย (Offline Mode)',
        });
      }
    });
  };

  // Sample calculation preview for 18,000 THB monthly staff
  const sampleDaily = 18000 / (draft.workingDaysPerMonth || 30);
  const sampleHourly = sampleDaily / (draft.hoursPerDay || 8);
  const samplePerMin =
    draft.latePerMinuteRate > 0 ? draft.latePerMinuteRate : sampleHourly / 60;

  return (
    <div className="space-y-4">
      {/* Header Action Bar */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-2">
            <CalendarClock size={18} className="text-[#5A8A88]" />
            <span>กฎการหักและรอบตัดเงินเดือน ({draft.branch})</span>
          </h2>
          <p className="text-[10.5px] md:text-[11px] text-[#6B8F8E] mt-0.5">
            ใช้คำนวณร่วมกับข้อมูลสแกนเวลาจาก Hello, Crenn และวันลาจาก Leave Portal
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isReadOnly && (
            <SaveButton
              onClick={handleSave}
              isSaving={isSaving}
              isDirty={isDirty}
              justSaved={justSaved}
              label="บันทึกการตั้งค่า"
            />
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-2.5 text-[11px] font-medium flex items-center gap-2 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 size={14} className="shrink-0" />
          ) : (
            <AlertCircle size={14} className="shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 1. Cutoff Cycle & Standard Work Basis */}
      <section className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-4">
        <h3 className="text-[13px] font-bold text-[#2D4A49] flex items-center gap-2">
          <CalendarClock size={15} className="text-[#5A8A88]" />
          <span>1. รอบตัดเงินเดือนและฐานวันทำงาน</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
              รูปแบบรอบจ่าย
            </label>
            <select
              value={draft.cycleType}
              disabled={isReadOnly}
              onChange={(e) => update('cycleType', e.target.value as PaySnapRule['cycleType'])}
              className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
            >
              <option value="monthly">รายเดือน (เดือนละ 1 ครั้ง)</option>
              <option value="semi_monthly">รายปักษ์ (เดือนละ 2 ครั้ง: 1–15 / 16–สิ้นเดือน)</option>
            </select>
          </div>

          {draft.cycleType === 'monthly' && (
            <div>
              <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
                วันตัดรอบ (Cut-off Day)
              </label>
              <select
                value={draft.cutoffDay >= 29 ? 31 : draft.cutoffDay}
                disabled={isReadOnly}
                onChange={(e) => update('cutoffDay', Number(e.target.value))}
                className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
              >
                <option value={20}>ทุกวันที่ 20 (นับ 21 – 20)</option>
                <option value={25}>ทุกวันที่ 25 (นับ 26 – 25)</option>
                <option value={26}>ทุกวันที่ 26 (นับ 27 – 26)</option>
                <option value={28}>ทุกวันที่ 28 (นับ 29 – 28)</option>
                <option value={31}>สิ้นเดือน (นับ 1 – สิ้นเดือน)</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
              วันจ่ายเงินเดือน (Pay Day)
            </label>
            <select
              value={draft.payDay >= 29 ? 31 : draft.payDay}
              disabled={isReadOnly}
              onChange={(e) => update('payDay', Number(e.target.value))}
              className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
            >
              <option value={25}>วันที่ 25 ของเดือน</option>
              <option value={28}>วันที่ 28 ของเดือน</option>
              <option value={30}>วันที่ 30 / สิ้นเดือน</option>
              <option value={31}>วันสุดท้ายของเดือน</option>
              <option value={1}>วันที่ 1</option>
              <option value={5}>วันที่ 5</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
                วันฐาน/เดือน
              </label>
              <input
                type="number"
                min={1}
                max={31}
                disabled={isReadOnly}
                value={draft.workingDaysPerMonth}
                onChange={(e) => update('workingDaysPerMonth', Number(e.target.value) || 30)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
              />
            </div>
            <div>
              <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
                ชม.ทำงาน/วัน
              </label>
              <input
                type="number"
                min={1}
                max={24}
                step={0.5}
                disabled={isReadOnly}
                value={draft.hoursPerDay}
                onChange={(e) => update('hoursPerDay', Number(e.target.value) || 8)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-[#F0F5F4] border border-[#D4E4E3] px-3.5 py-2.5 text-[10.5px] text-[#2D4A49] flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-semibold text-[#5A8A88]">ตัวอย่างพนักงานเงินเดือน 18,000 บาท:</span>
          <span className="tabular-nums">ค่าแรง/วัน ≈ <strong>{formatTHB(sampleDaily)} ฿</strong></span>
          <span className="tabular-nums">ค่าแรง/ชม. ≈ <strong>{formatTHB(sampleHourly)} ฿</strong></span>
          <span className="tabular-nums">อัตรามาสาย/นาที ≈ <strong>{formatTHB(samplePerMin)} ฿</strong></span>
        </div>
      </section>

      {/* 2. Late Deduction Rules */}
      <section className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-4">
        <h3 className="text-[13px] font-bold text-[#2D4A49] flex items-center gap-2">
          <Clock size={15} className="text-amber-600" />
          <span>2. เกณฑ์การหักมาสาย (Late Deduction)</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
          {LATE_MODES.map((m) => {
            const active = draft.lateDeductionMode === m.value;
            return (
              <button
                key={m.value}
                type="button"
                disabled={isReadOnly}
                onClick={() => update('lateDeductionMode', m.value)}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                  active
                    ? 'bg-[#E8F3F2] border-[#5A8A88] ring-1 ring-[#5A8A88]/40'
                    : 'bg-[#F8FBFB] border-[#D4E4E3] hover:border-[#A8BCBB]'
                }`}
              >
                <div className="text-[11px] font-bold text-[#2D4A49]">{m.label}</div>
                <div className="text-[9.5px] text-[#6B8F8E] mt-0.5 leading-snug">{m.desc}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
              อนุโลมสาย (นาที) <span className="text-[#6B8F8E] font-normal">(0 = ใช้ตามกะงาน)</span>
            </label>
            <input
              type="number"
              min={0}
              max={120}
              disabled={isReadOnly}
              value={draft.lateGraceMinutes}
              onChange={(e) => update('lateGraceMinutes', Math.max(0, Number(e.target.value) || 0))}
              className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
            />
          </div>

          {(draft.lateDeductionMode === 'per_minute' || draft.lateDeductionMode === 'both') && (
            <div>
              <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
                อัตราหักต่อนาที (฿) <span className="text-[#6B8F8E] font-normal">(0 = คำนวณอัตโนมัติ)</span>
              </label>
              <input
                type="number"
                min={0}
                step={0.5}
                disabled={isReadOnly}
                value={draft.latePerMinuteRate}
                onChange={(e) =>
                  update('latePerMinuteRate', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
              />
            </div>
          )}

          <div>
            <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
              ตัดเบี้ยขยันเมื่อสายรวม (นาที) <span className="text-[#6B8F8E] font-normal">(0 = ปิด)</span>
            </label>
            <input
              type="number"
              min={0}
              disabled={isReadOnly}
              value={draft.lateCancelDiligenceMinutes}
              onChange={(e) =>
                update('lateCancelDiligenceMinutes', Math.max(0, Number(e.target.value) || 0))
              }
              className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
            />
          </div>

          <div>
            <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
              ตัดเบี้ยขยันเมื่อสายครบ (ครั้ง) <span className="text-[#6B8F8E] font-normal">(0 = ปิด)</span>
            </label>
            <input
              type="number"
              min={0}
              disabled={isReadOnly}
              value={draft.lateCancelDiligenceCount}
              onChange={(e) =>
                update('lateCancelDiligenceCount', Math.max(0, Number(e.target.value) || 0))
              }
              className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
            />
          </div>
        </div>

        {draft.lateDeductionMode === 'tiered' && (
          <div className="space-y-2 pt-2 border-t border-[#E8F3F2]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#2D4A49]">
                ตารางขั้นบันไดการหักมาสาย
              </span>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={addTier}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] text-[10.5px] font-semibold cursor-pointer"
                >
                  <Plus size={13} />
                  <span>เพิ่มขั้น</span>
                </button>
              )}
            </div>
            <div className="space-y-2">
              {draft.lateTiers.map((tier, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-center bg-[#F8FBFB] border border-[#D4E4E3] rounded-xl p-2"
                >
                  <div className="col-span-3 sm:col-span-2">
                    <label className="block text-[9px] text-[#6B8F8E]">ตั้งแต่ (นาที)</label>
                    <input
                      type="number"
                      min={0}
                      disabled={isReadOnly}
                      value={tier.minMinutes}
                      onChange={(e) => updateTier(idx, { minMinutes: Number(e.target.value) || 0 })}
                      className="w-full h-8 px-2 rounded border border-[#D4E4E3] bg-white text-[11px] tabular-nums"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2">
                    <label className="block text-[9px] text-[#6B8F8E]">ถึง (ว่าง=ไม่จำกัด)</label>
                    <input
                      type="number"
                      min={0}
                      disabled={isReadOnly}
                      value={tier.maxMinutes ?? ''}
                      placeholder="∞"
                      onChange={(e) =>
                        updateTier(idx, {
                          maxMinutes: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      className="w-full h-8 px-2 rounded border border-[#D4E4E3] bg-white text-[11px] tabular-nums"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-3">
                    <label className="block text-[9px] text-[#6B8F8E]">ยอดหัก (บาท)</label>
                    <input
                      type="number"
                      min={0}
                      disabled={isReadOnly}
                      value={tier.amount}
                      onChange={(e) => updateTier(idx, { amount: Number(e.target.value) || 0 })}
                      className="w-full h-8 px-2 rounded border border-[#D4E4E3] bg-white text-[11px] tabular-nums"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-4">
                    <label className="block text-[9px] text-[#6B8F8E]">คิดแบบ</label>
                    <select
                      disabled={isReadOnly}
                      value={tier.unit}
                      onChange={(e) =>
                        updateTier(idx, {
                          unit: e.target.value === 'per_minute' ? 'per_minute' : 'per_time',
                        })
                      }
                      className="w-full h-8 px-2 rounded border border-[#D4E4E3] bg-white text-[11px]"
                    >
                      <option value="per_time">ต่อครั้ง</option>
                      <option value="per_minute">ต่อนาที</option>
                    </select>
                  </div>
                  <div className="col-span-1 flex justify-end pt-3">
                    {!isReadOnly && draft.lateTiers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeTier(idx)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                        title="ลบขั้น"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 3. Absent & Leave Pay Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-5 bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-3.5">
          <h3 className="text-[13px] font-bold text-[#2D4A49] flex items-center gap-2">
            <UserX size={15} className="text-rose-600" />
            <span>3. เกณฑ์การขาดงาน (Absent)</span>
          </h3>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F8FBFB] border border-[#D4E4E3] cursor-pointer">
            <div>
              <div className="text-[11px] font-bold text-[#2D4A49]">
                หักเงินเมื่อขาดงาน (พนักงานรายเดือน)
              </div>
              <div className="text-[9.5px] text-[#6B8F8E]">
                เมื่อถึงวันทำงานแต่ไม่พบเช็คอินและไม่มีใบลาอนุมัติ
              </div>
            </div>
            <input
              type="checkbox"
              disabled={isReadOnly}
              checked={draft.absentDeductionEnabled}
              onChange={(e) => update('absentDeductionEnabled', e.target.checked)}
              className="w-4 h-4 accent-[#5A8A88]"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
                ตัวคูณการหัก (เท่า/วัน)
              </label>
              <input
                type="number"
                min={0}
                max={3}
                step={0.5}
                disabled={isReadOnly || !draft.absentDeductionEnabled}
                value={draft.absentMultiplier}
                onChange={(e) => update('absentMultiplier', Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums disabled:opacity-50"
              />
            </div>

            <label className="flex items-center gap-2 p-2.5 mt-4 rounded-xl bg-[#F8FBFB] border border-[#D4E4E3] cursor-pointer">
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={draft.absentCancelDiligence}
                onChange={(e) => update('absentCancelDiligence', e.target.checked)}
                className="w-4 h-4 accent-[#5A8A88]"
              />
              <span className="text-[10.5px] font-semibold text-[#2D4A49]">ตัดเบี้ยขยันเมื่อขาดงาน</span>
            </label>
          </div>
        </section>

        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-3">
          <h3 className="text-[13px] font-bold text-[#2D4A49]">
            4. เงื่อนไขประเภทการลา (จาก Leave Portal)
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {LEAVE_TYPE_ORDER.map((typeKey) => {
              const st = LEAVE_TYPE_STYLES[typeKey];
              const lRule = draft.leavePayRules[typeKey];
              return (
                <div
                  key={typeKey}
                  className={`rounded-xl border p-2.5 space-y-2 ${st.detailCardSurfaceClass}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                      <span>{st.emoji}</span>
                      <span>{st.shortLabelTh}</span>
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={lRule.paid}
                        onChange={(e) =>
                          updateLeaveRule(typeKey, {
                            paid: e.target.checked,
                            payPercent: e.target.checked ? (lRule.payPercent || 100) : 0,
                          })
                        }
                        className="w-3.5 h-3.5 accent-[#5A8A88]"
                      />
                      <span>{lRule.paid ? 'รับค่าจ้าง' : 'ไม่รับค่าจ้าง'}</span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#6B8F8E]">จ่าย</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={isReadOnly || !lRule.paid}
                        value={lRule.payPercent}
                        onChange={(e) =>
                          updateLeaveRule(typeKey, {
                            payPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                          })
                        }
                        className="w-14 h-7 px-1.5 rounded border border-[#D4E4E3] bg-white text-center tabular-nums disabled:opacity-50"
                      />
                      <span className="text-[#6B8F8E]">%</span>
                    </div>

                    <label className="inline-flex items-center gap-1 text-[9.5px] text-[#2D4A49] cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={lRule.cancelDiligence}
                        onChange={(e) =>
                          updateLeaveRule(typeKey, { cancelDiligence: e.target.checked })
                        }
                        className="w-3.5 h-3.5 accent-rose-500"
                      />
                      <span>ตัดเบี้ยขยัน</span>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* 5. OT & Social Security (SSO) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-3.5">
          <h3 className="text-[13px] font-bold text-[#2D4A49] flex items-center gap-2">
            <Sparkles size={15} className="text-[#5A8A88]" />
            <span>5. การคำนวณโอที (OT จาก Hello, Crenn)</span>
          </h3>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F8FBFB] border border-[#D4E4E3] cursor-pointer">
            <span className="text-[11px] font-bold text-[#2D4A49]">
              เปิดคำนวณเงิน OT อัตโนมัติ (1x / 1.5x / 2x / 3x)
            </span>
            <input
              type="checkbox"
              disabled={isReadOnly}
              checked={draft.otEnabled}
              onChange={(e) => update('otEnabled', e.target.checked)}
              className="w-4 h-4 accent-[#5A8A88]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
                ฐานคำนวณ OT ต่อชั่วโมง
              </label>
              <select
                value={draft.otRateBasis}
                disabled={isReadOnly || !draft.otEnabled}
                onChange={(e) =>
                  update('otRateBasis', e.target.value as PaySnapRule['otRateBasis'])
                }
                className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11px] disabled:opacity-50"
              >
                <option value="hourly_from_base">คำนวณจากฐานเงินเดือน/ค่าแรงจริง</option>
                <option value="fixed_hourly">ใช้อัตราต่อชั่วโมงคงที่ทั้งสาขา</option>
              </select>
            </div>
            {draft.otRateBasis === 'fixed_hourly' && (
              <div>
                <label className="block text-[10.5px] font-semibold text-[#2D4A49] mb-1">
                  อัตราฐาน OT (฿/ชม.)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={isReadOnly || !draft.otEnabled}
                  value={draft.otFixedHourlyRate}
                  onChange={(e) =>
                    update('otFixedHourlyRate', Math.max(0, Number(e.target.value) || 0))
                  }
                  className="w-full h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums"
                />
              </div>
            )}
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-3.5">
          <h3 className="text-[13px] font-bold text-[#2D4A49] flex items-center gap-2">
            <ShieldCheck size={15} className="text-emerald-600" />
            <span>6. ประกันสังคม (SSO)</span>
          </h3>

          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F8FBFB] border border-[#D4E4E3] cursor-pointer">
            <span className="text-[11px] font-bold text-[#2D4A49]">
              เปิดหักประกันสังคมอัตโนมัติ (ปรับยกเว้นรายคนได้)
            </span>
            <input
              type="checkbox"
              disabled={isReadOnly}
              checked={draft.ssoEnabled}
              onChange={(e) => update('ssoEnabled', e.target.checked)}
              className="w-4 h-4 accent-[#5A8A88]"
            />
          </label>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[10px] font-semibold text-[#2D4A49] mb-1">อัตรา (%)</label>
              <input
                type="number"
                min={0}
                max={20}
                step={0.5}
                disabled={isReadOnly || !draft.ssoEnabled}
                value={draft.ssoRatePct}
                onChange={(e) => update('ssoRatePct', Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#2D4A49] mb-1">เพดานสูงสุด (฿)</label>
              <input
                type="number"
                min={0}
                disabled={isReadOnly || !draft.ssoEnabled}
                value={draft.ssoMaxAmount}
                onChange={(e) => update('ssoMaxAmount', Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-[#2D4A49] mb-1">ฐานขั้นต่ำ (฿)</label>
              <input
                type="number"
                min={0}
                disabled={isReadOnly || !draft.ssoEnabled}
                value={draft.ssoMinWage}
                onChange={(e) => update('ssoMinWage', Math.max(0, Number(e.target.value) || 0))}
                className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] tabular-nums disabled:opacity-50"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
