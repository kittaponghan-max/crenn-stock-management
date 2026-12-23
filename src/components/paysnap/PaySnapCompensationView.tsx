import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Search,
  Users,
  X,
} from 'lucide-react';
import {
  PaySnapEmployeeDirectoryRow,
  PaySnapEmployeeProfile,
  PaySnapPayType,
  formatTHB,
} from '../../utils/paysnap';
import { SaveButton, useSaveState } from '../ui/SaveButton';

interface PaySnapCompensationViewProps {
  branch: string;
  employees: PaySnapEmployeeDirectoryRow[];
  profiles: PaySnapEmployeeProfile[];
  isReadOnly?: boolean;
  onSaveProfiles: (
    nextProfiles: PaySnapEmployeeProfile[]
  ) => Promise<{ savedToDb: boolean; sqlMissing?: boolean; error?: string }>;
  onDirtyChange?: (dirty: boolean) => void;
}

const makeEmptyProfile = (
  branch: string,
  emp: PaySnapEmployeeDirectoryRow
): PaySnapEmployeeProfile => ({
  branch,
  userId: emp.id,
  userName: emp.name,
  payType: emp.employmentStatus === 'Part Time' ? 'hourly' : 'monthly',
  baseSalary: 0,
  positionAllowance: 0,
  diligenceBonus: 0,
  otherAllowance: 0,
  ssoEnabled: emp.employmentStatus !== 'Part Time',
  ssoCustomAmount: null,
  taxWithholding: 0,
  bankName: '',
  bankAccount: '',
  isActive: true,
  notes: '',
});

const payTypeLabel = (t: PaySnapPayType) =>
  t === 'monthly' ? 'รายเดือน' : t === 'daily' ? 'รายวัน' : 'รายชั่วโมง';

export const PaySnapCompensationView: React.FC<PaySnapCompensationViewProps> = ({
  branch,
  employees,
  profiles,
  isReadOnly = false,
  onSaveProfiles,
  onDirtyChange,
}) => {
  const [draftProfiles, setDraftProfiles] = useState<PaySnapEmployeeProfile[]>(profiles);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{
    emp: PaySnapEmployeeDirectoryRow;
    profile: PaySnapEmployeeProfile;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );
  const { isDirty, isSaving, justSaved, markDirty, setIsDirty, runSave } = useSaveState({
    enableUnloadGuard: true,
  });

  useEffect(() => {
    setDraftProfiles(profiles);
    setIsDirty(false);
  }, [profiles, setIsDirty]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const profileMap = useMemo(() => {
    const map = new Map<string, PaySnapEmployeeProfile>();
    draftProfiles.forEach((p) => map.set(p.userName.trim().toLowerCase(), p));
    return map;
  }, [draftProfiles]);

  const mergedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .map((emp) => ({
        emp,
        profile: profileMap.get(emp.name.trim().toLowerCase()) || makeEmptyProfile(branch, emp),
        hasSaved: profileMap.has(emp.name.trim().toLowerCase()),
      }))
      .filter((row) => {
        if (!q) return true;
        return (
          row.emp.name.toLowerCase().includes(q) ||
          row.emp.role.toLowerCase().includes(q) ||
          (row.emp.employmentStatus || '').toLowerCase().includes(q)
        );
      });
  }, [employees, profileMap, branch, search]);

  const configuredCount = useMemo(
    () =>
      employees.filter((e) => {
        const p = profileMap.get(e.name.trim().toLowerCase());
        return p && p.baseSalary > 0;
      }).length,
    [employees, profileMap]
  );

  const applyModalEdit = () => {
    if (!editing || isReadOnly) return;
    const nextList = draftProfiles.filter(
      (p) => p.userName.trim().toLowerCase() !== editing.emp.name.trim().toLowerCase()
    );
    nextList.push({ ...editing.profile, branch, userName: editing.emp.name });
    setDraftProfiles(nextList);
    setEditing(null);
    markDirty();
    setFeedback(null);
  };

  const handleSaveAll = async () => {
    if (isReadOnly) return;
    setFeedback(null);
    await runSave(async () => {
      const res = await onSaveProfiles(draftProfiles);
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
            ? 'บันทึกฐานเงินเดือนพนักงานขึ้น Supabase สำเร็จ'
            : 'บันทึกในเครื่องเรียบร้อย (Offline Mode)',
        });
      }
    });
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-2">
            <Users size={18} className="text-[#5A8A88]" />
            <span>ฐานเงินเดือนและสวัสดิการพนักงาน ({branch})</span>
          </h2>
          <p className="text-[10.5px] md:text-[11px] text-[#6B8F8E] mt-0.5 tabular-nums">
            ตั้งค่าแล้ว {configuredCount} / {employees.length} คน · ดึงรายชื่อสดจาก User Security Settings
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B8F8E]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อหรือตำแหน่ง..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11px] focus:outline-none focus:border-[#5A8A88]"
            />
          </div>
          {!isReadOnly && (
            <SaveButton
              onClick={handleSaveAll}
              isSaving={isSaving}
              isDirty={isDirty}
              justSaved={justSaved}
              label="บันทึกทั้งหมด"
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

      {/* Employee Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {mergedRows.map(({ emp, profile }) => {
          const isConfigured = profile.baseSalary > 0;
          return (
            <div
              key={emp.name}
              className={`bg-white rounded-2xl border shadow-xs p-4 flex flex-col justify-between gap-3 transition-colors ${
                !profile.isActive
                  ? 'border-slate-200 opacity-65'
                  : isConfigured
                    ? 'border-[#D4E4E3]'
                    : 'border-amber-200 bg-amber-50/20'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-[13px] font-bold text-[#2D4A49] truncate">{emp.name}</h3>
                    {!profile.isActive && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                        ไม่นำมาคำนวณ
                      </span>
                    )}
                    {!isConfigured && profile.isActive && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold">
                        ยังไม่ตั้งฐาน
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-[#6B8F8E] mt-0.5">
                    {emp.role} · {emp.employmentStatus || 'Full Time'}
                    {emp.startDate ? ` · เริ่ม ${emp.startDate}` : ''}
                  </p>
                </div>

                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setEditing({ emp, profile: { ...profile } })}
                    className="p-2 rounded-lg bg-[#F0F5F4] hover:bg-[#D4E4E3] text-[#2D4A49] transition cursor-pointer shrink-0"
                    title="แก้ไขฐานเงินเดือน"
                  >
                    <Edit3 size={14} />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E8F3F2] text-[10.5px]">
                <div>
                  <div className="text-[9.5px] text-[#6B8F8E]">
                    {payTypeLabel(profile.payType)}
                  </div>
                  <div className="font-bold text-[#2D4A49] tabular-nums text-[12px]">
                    {formatTHB(profile.baseSalary, profile.payType !== 'monthly')} ฿
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#6B8F8E]">เบี้ยขยัน / ตำแหน่ง</div>
                  <div className="font-semibold text-[#2D4A49] tabular-nums">
                    {formatTHB(profile.diligenceBonus, false)} / {formatTHB(profile.positionAllowance + profile.otherAllowance, false)} ฿
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#6B8F8E]">ประกันสังคม</div>
                  <div className="font-semibold text-[#2D4A49]">
                    {profile.ssoEnabled
                      ? profile.ssoCustomAmount != null
                        ? `คงที่ ${formatTHB(profile.ssoCustomAmount, false)} ฿`
                        : 'คำนวณอัตโนมัติ'
                      : 'ไม่หัก'}
                  </div>
                </div>
                <div>
                  <div className="text-[9.5px] text-[#6B8F8E]">บัญชี</div>
                  <div className="font-medium text-[#2D4A49] truncate">
                    {profile.bankName || profile.bankAccount
                      ? `${profile.bankName} ${profile.bankAccount}`.trim()
                      : '-'}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {mergedRows.length === 0 && (
        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-8 text-center text-[11.5px] text-[#6B8F8E]">
          ไม่พบรายชื่อพนักงานที่ตรงกับคำค้นหา
        </div>
      )}

      {/* Edit Employee Compensation Modal (No backdrop/Escape close per §12) */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#1B3130]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-[#2D4A49] text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-[14px] font-bold">ตั้งค่าค่าจ้าง: {editing.emp.name}</h3>
                <p className="text-[10.5px] text-[#D4E4E3]">
                  {editing.emp.role} · {editing.emp.employmentStatus || 'Full Time'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
                title="ปิด"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-[11px]">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">รูปแบบค่าจ้าง</label>
                  <select
                    value={editing.profile.payType}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: {
                          ...editing.profile,
                          payType: e.target.value as PaySnapPayType,
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB]"
                  >
                    <option value="monthly">รายเดือน (Monthly)</option>
                    <option value="daily">รายวัน (Daily)</option>
                    <option value="hourly">รายชั่วโมง (Hourly)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">
                    {editing.profile.payType === 'monthly'
                      ? 'ฐานเงินเดือน (฿)'
                      : editing.profile.payType === 'daily'
                        ? 'ค่าแรง/วัน (฿)'
                        : 'ค่าแรง/ชั่วโมง (฿)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={editing.profile.payType === 'hourly' ? 1 : 100}
                    value={editing.profile.baseSalary}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: {
                          ...editing.profile,
                          baseSalary: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">ค่าตำแหน่ง (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.profile.positionAllowance}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: {
                          ...editing.profile,
                          positionAllowance: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">เบี้ยขยัน (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.profile.diligenceBonus}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: {
                          ...editing.profile,
                          diligenceBonus: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">ค่าอื่นๆ ประจำ (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.profile.otherAllowance}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: {
                          ...editing.profile,
                          otherAllowance: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 items-end pt-1">
                <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.profile.ssoEnabled}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: { ...editing.profile, ssoEnabled: e.target.checked },
                      })
                    }
                    className="w-4 h-4 accent-[#5A8A88]"
                  />
                  <span className="font-semibold text-[#2D4A49]">หัก SSO</span>
                </label>

                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">
                    SSO คงที่ <span className="font-normal text-[#6B8F8E]">(ว่าง=อัตโนมัติ)</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!editing.profile.ssoEnabled}
                    value={editing.profile.ssoCustomAmount ?? ''}
                    placeholder="อัตโนมัติ"
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: {
                          ...editing.profile,
                          ssoCustomAmount:
                            e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums disabled:opacity-50"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">ภาษี ณ ที่จ่าย (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={editing.profile.taxWithholding}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: {
                          ...editing.profile,
                          taxWithholding: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">ธนาคาร</label>
                  <input
                    type="text"
                    value={editing.profile.bankName}
                    placeholder="เช่น กสิกรไทย / ไทยพาณิชย์"
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: { ...editing.profile, bankName: e.target.value },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">เลขบัญชี</label>
                  <input
                    type="text"
                    value={editing.profile.bankAccount}
                    placeholder="xxx-x-xxxxx-x"
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: { ...editing.profile, bankAccount: e.target.value },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F8FBFB] border border-[#D4E4E3] cursor-pointer">
                <span className="font-semibold text-[#2D4A49]">
                  นำพนักงานคนนี้มารวมในรอบคำนวณเงินเดือน
                </span>
                <input
                  type="checkbox"
                  checked={editing.profile.isActive}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      profile: { ...editing.profile, isActive: e.target.checked },
                    })
                  }
                  className="w-4 h-4 accent-[#5A8A88]"
                />
              </label>

              <div>
                <label className="block font-semibold text-[#2D4A49] mb-1">หมายเหตุ</label>
                <input
                  type="text"
                  value={editing.profile.notes}
                  placeholder="เงื่อนไขพิเศษหรือหมายเหตุเพิ่มเติม"
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      profile: { ...editing.profile, notes: e.target.value },
                    })
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB]"
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[#D4E4E3] bg-[#F8FBFB] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-8 px-4 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[11px] font-semibold cursor-pointer"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={applyModalEdit}
                className="h-8 px-4 rounded-lg bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-semibold cursor-pointer"
              >
                นำไปใช้ (รอกดบันทึกทั้งหมด)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
