import React, { useMemo, useState, useRef } from 'react';
import { Ingredient, StockRecord } from '../types';
import { format } from 'date-fns';
import { AlertTriangle, Package, ShoppingCart, CheckCircle2, TrendingDown, AlertCircle, Filter, Coffee, ChefHat, LayoutGrid, ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';

interface DashboardProps {
  ingredients: Ingredient[];
  stockRecord: StockRecord;
  allowedDepartments?: ('Bar' | 'Bakery')[];
}

type FilterType = 'all' | 'outOfStock' | 'lowStock' | 'goodStock' | 'needsAttention';
type DepartmentFilter = 'All' | 'Bar' | 'Bakery';

export function Dashboard({ ingredients, stockRecord, allowedDepartments = ['Bar', 'Bakery'] }: DashboardProps) {
  const [activeFilter, setActiveFilter] = useState<FilterType>('needsAttention');
  const initialDept = allowedDepartments.length === 2 ? 'All' : allowedDepartments[0] || 'All';
  const [activeDepartment, setActiveDepartment] = useState<DepartmentFilter>(initialDept);
  const tableContainerRef = useRef<HTMLDivElement>(null);

  const scrollTable = (direction: 'up' | 'down' | 'left' | 'right') => {
    if (!tableContainerRef.current) return;
    const scrollAmount = 200;
    switch (direction) {
      case 'up': tableContainerRef.current.scrollBy({ top: -scrollAmount, behavior: 'smooth' }); break;
      case 'down': tableContainerRef.current.scrollBy({ top: scrollAmount, behavior: 'smooth' }); break;
      case 'left': tableContainerRef.current.scrollBy({ left: -scrollAmount, behavior: 'smooth' }); break;
      case 'right': tableContainerRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' }); break;
    }
  };

  // Filter ingredients by department first
  const departmentIngredients = useMemo(() => {
    const allowedIngs = ingredients.filter(ing => allowedDepartments.includes(ing.department as any));
    if (activeDepartment === 'All') return allowedIngs;
    return allowedIngs.filter(ing => ing.department === activeDepartment);
  }, [ingredients, activeDepartment, allowedDepartments]);

  // Calculate latest stock for each ingredient using forward-rolling logic
  const latestStock = useMemo(() => {
    const stockMap: Record<string, { stock: number; date: string }> = {};
    
    // Get all available dates in the stock record and sort them ascending (oldest first)
    const sortedDatesAsc = Object.keys(stockRecord).sort();
    
    // Create a tracker for the rolling stock
    const currentRemaining: Record<string, number> = {};
    const lastUpdateDate: Record<string, string> = {};

    sortedDatesAsc.forEach(dateKey => {
      departmentIngredients.forEach(ing => {
        const id = ing.id;
        const val = stockRecord[dateKey]?.[id];
        
        if (typeof val === 'number') {
          currentRemaining[id] = val;
          lastUpdateDate[id] = dateKey;
        } else if (val) {
          const inVal = val.in === null ? undefined : val.in;
          const outVal = val.out === null ? undefined : val.out;
          const explicitRemaining = val.remaining === null ? undefined : val.remaining;

          if (explicitRemaining !== undefined) {
             currentRemaining[id] = explicitRemaining;
             lastUpdateDate[id] = dateKey;
          } else {
             if (currentRemaining[id] !== undefined || inVal !== undefined || outVal !== undefined) {
               const prevRemaining = currentRemaining[id] || 0;
               const added = inVal || 0;
               const removed = outVal || 0;
               currentRemaining[id] = prevRemaining + added - removed;
               lastUpdateDate[id] = dateKey;
             }
          }
        }
      });
    });

    departmentIngredients.forEach(ing => {
       stockMap[ing.id] = { 
         stock: currentRemaining[ing.id] || 0, 
         date: lastUpdateDate[ing.id] || '-' 
       };
    });

    return stockMap;
  }, [departmentIngredients, stockRecord]);

  const stats = useMemo(() => {
    let outOfStock = 0;
    let lowStock = 0;
    let goodStock = 0;

    departmentIngredients.forEach(ing => {
      const record = latestStock[ing.id];
      if (!record) return;
      if (record.stock === 0) {
        outOfStock++;
      } else if (record.stock <= ing.minStock) {
        lowStock++;
      } else {
        goodStock++;
      }
    });

    return { outOfStock, lowStock, goodStock, total: departmentIngredients.length };
  }, [departmentIngredients, latestStock]);

  const filteredIngredients = useMemo(() => {
    let filtered = departmentIngredients;
    
    if (activeFilter === 'outOfStock') {
      filtered = departmentIngredients.filter(ing => (latestStock[ing.id]?.stock || 0) === 0);
    } else if (activeFilter === 'lowStock') {
      filtered = departmentIngredients.filter(ing => {
        const stock = latestStock[ing.id]?.stock || 0;
        return stock > 0 && stock <= ing.minStock;
      });
    } else if (activeFilter === 'goodStock') {
      filtered = departmentIngredients.filter(ing => {
        const stock = latestStock[ing.id]?.stock || 0;
        return stock > ing.minStock;
      });
    } else if (activeFilter === 'needsAttention') {
      filtered = departmentIngredients.filter(ing => {
        const stock = latestStock[ing.id]?.stock || 0;
        return stock <= ing.minStock;
      });
    }

    return [...filtered].sort((a, b) => {
      const stockA = latestStock[a.id]?.stock || 0;
      const stockB = latestStock[b.id]?.stock || 0;
      return stockA - stockB;
    });
  }, [ingredients, latestStock, activeFilter]);

  const tableHeaderInfo = useMemo(() => {
    switch (activeFilter) {
      case 'all': return { title: 'รายการสินค้าทั้งหมด (All Items)', icon: <Package className="text-blue-500" size={20} />, color: 'text-blue-700', bg: 'bg-blue-100' };
      case 'outOfStock': return { title: 'สินค้าหมด (Out of Stock)', icon: <AlertCircle className="text-red-500" size={20} />, color: 'text-red-700', bg: 'bg-red-100' };
      case 'lowStock': return { title: 'สินค้าใกล้หมด (Low Stock)', icon: <TrendingDown className="text-orange-500" size={20} />, color: 'text-orange-700', bg: 'bg-orange-100' };
      case 'goodStock': return { title: 'สินค้าสถานะปกติ (Good Stock)', icon: <CheckCircle2 className="text-green-500" size={20} />, color: 'text-green-700', bg: 'bg-green-100' };
      case 'needsAttention': return { title: 'รายการที่ต้องสั่งซื้อด่วน (Needs Attention)', icon: <AlertTriangle className="text-orange-500" size={20} />, color: 'text-orange-700', bg: 'bg-orange-100' };
    }
  }, [activeFilter]);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 sm:p-5 shadow-[0_2px_8px_rgba(90,138,136,0.08)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[10px] bg-[#E8F3F2] flex items-center justify-center text-[#5A8A88] border border-[#D4E4E3]/50 shadow-xs shrink-0">
            <LayoutGrid size={18} />
          </div>
          <div>
            <h1 className="text-[14px] md:text-[15px] font-[700] text-[#2D4A49] tracking-tight leading-snug">
              ภาพรวมสต็อกสินค้า (Dashboard)
            </h1>
            <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 leading-relaxed">สรุปสถานะวัตถุดิบและรายการที่ต้องสั่งซื้อ</p>
          </div>
        </div>
        
        <div className="inline-flex items-center gap-0.5 bg-[#F0F5F4] p-0.5 rounded-[8px] border border-[#D4E4E3] self-start md:self-auto flex-wrap max-w-full">
          {(['All', 'Bar', 'Bakery'] as DepartmentFilter[])
          .filter(dept => dept === 'All' ? allowedDepartments.length === 2 : allowedDepartments.includes(dept as any))
          .map((dept) => {
            const isActive = activeDepartment === dept;
            const Icon = dept === 'All' ? LayoutGrid : dept === 'Bar' ? Coffee : ChefHat;
            
            return (
              <button
                key={dept}
                type="button"
                onClick={() => {
                  setActiveDepartment(dept);
                  setActiveFilter('needsAttention');
                }}
                className={cn(
                  "flex items-center gap-1.5 px-2.5 min-h-[34px] md:min-h-0 md:py-1 rounded-[6px] text-[10px] md:text-[11px] font-[600] transition-colors cursor-pointer whitespace-nowrap",
                  isActive 
                    ? "bg-[#5A8A88] text-white shadow-xs" 
                    : "text-[#2D4A49] hover:bg-white"
                )}
              >
                <Icon size={13} className={isActive ? "text-white" : "text-[#5A8A88]"} />
                <span>
                  {dept === 'All' ? 'ทั้งหมด' : dept === 'Bar' ? 'บาร์ (Bar)' : 'ครัว (Bakery)'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Stats Grid (2x2 on Mobile, 4 cols on Tablet/Desktop per DESIGN_STANDARD v1.8) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <div 
          onClick={() => setActiveFilter(activeFilter === 'all' ? 'needsAttention' : 'all')}
          className={cn(
            "bg-white p-3.5 md:p-5 rounded-2xl border shadow-sm flex items-center gap-2.5 sm:gap-4 cursor-pointer transition-all hover:shadow-md min-w-0",
            activeFilter === 'all' ? "border-blue-500 ring-2 ring-blue-200" : "border-slate-200"
          )}
        >
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-blue-50 flex items-center justify-center shrink-0">
            <Package className="text-blue-600" size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] md:text-[12px] font-medium text-slate-500 leading-snug">รายการทั้งหมด</p>
            <h3 className="text-xl md:text-2xl font-bold text-slate-800 tabular-nums">{stats.total}</h3>
          </div>
        </div>

        <div 
          onClick={() => setActiveFilter(activeFilter === 'outOfStock' ? 'needsAttention' : 'outOfStock')}
          className={cn(
            "bg-white p-3.5 md:p-5 rounded-2xl border shadow-sm flex items-center gap-2.5 sm:gap-4 cursor-pointer transition-all hover:shadow-md min-w-0",
            activeFilter === 'outOfStock' ? "border-red-500 ring-2 ring-red-200" : "border-red-100"
          )}
        >
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-red-50 flex items-center justify-center shrink-0">
            <AlertCircle className="text-red-600" size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] md:text-[12px] font-medium text-red-600 leading-snug">สินค้าหมด (Out of Stock)</p>
            <h3 className="text-xl md:text-2xl font-bold text-red-700 tabular-nums">{stats.outOfStock}</h3>
          </div>
        </div>

        <div 
          onClick={() => setActiveFilter(activeFilter === 'lowStock' ? 'needsAttention' : 'lowStock')}
          className={cn(
            "bg-white p-3.5 md:p-5 rounded-2xl border shadow-sm flex items-center gap-2.5 sm:gap-4 cursor-pointer transition-all hover:shadow-md min-w-0",
            activeFilter === 'lowStock' ? "border-orange-500 ring-2 ring-orange-200" : "border-orange-100"
          )}
        >
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-orange-50 flex items-center justify-center shrink-0">
            <TrendingDown className="text-orange-600" size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] md:text-[12px] font-medium text-orange-600 leading-snug">ใกล้หมด (Low Stock)</p>
            <h3 className="text-xl md:text-2xl font-bold text-orange-700 tabular-nums">{stats.lowStock}</h3>
          </div>
        </div>

        <div 
          onClick={() => setActiveFilter(activeFilter === 'goodStock' ? 'needsAttention' : 'goodStock')}
          className={cn(
            "bg-white p-3.5 md:p-5 rounded-2xl border shadow-sm flex items-center gap-2.5 sm:gap-4 cursor-pointer transition-all hover:shadow-md min-w-0",
            activeFilter === 'goodStock' ? "border-green-500 ring-2 ring-green-200" : "border-green-100"
          )}
        >
          <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-green-50 flex items-center justify-center shrink-0">
            <CheckCircle2 className="text-green-600" size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] md:text-[12px] font-medium text-green-600 leading-snug">สถานะปกติ</p>
            <h3 className="text-xl md:text-2xl font-bold text-green-700 tabular-nums">{stats.goodStock}</h3>
          </div>
        </div>
      </div>

      {/* Alerts Section */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-[#D4E4E3] bg-[#F8FAFA] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            {tableHeaderInfo.icon}
            <h3 className="font-bold text-[#2D4A49] text-[12px] md:text-[13px] flex items-center flex-wrap gap-1.5">
              <span>{tableHeaderInfo.title}</span>
              <span className="text-[#A8BCBB] font-normal">|</span>
              <span className={cn(
                "px-2 py-0.5 rounded-md text-[9.5px] md:text-[10.5px] font-bold uppercase whitespace-nowrap shrink-0",
                activeDepartment === 'All' ? "bg-blue-100 text-blue-700" :
                activeDepartment === 'Bar' ? "bg-orange-100 text-orange-700" :
                "bg-pink-100 text-pink-700"
              )}>
                {activeDepartment === 'All' ? 'ทุกแผนก' : activeDepartment === 'Bar' ? 'แผนกบาร์' : 'แผนกครัว'}
              </span>
            </h3>
            <span className={cn("py-0.5 px-2 rounded-full text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap shrink-0 tabular-nums", tableHeaderInfo.bg, tableHeaderInfo.color)}>
              {filteredIngredients.length} รายการ
            </span>
          </div>
          {activeFilter !== 'needsAttention' && (
            <button 
              type="button"
              onClick={() => setActiveFilter('needsAttention')}
              className="text-[10px] md:text-[11px] text-[#2D4A49] hover:bg-[#F0F5F4] flex items-center gap-1 bg-white border border-[#D4E4E3] px-2.5 h-[38px] md:h-[32px] rounded-[8px] shadow-2xs transition-colors cursor-pointer whitespace-nowrap"
            >
              <Filter size={13} />
              ล้างตัวกรอง
            </button>
          )}
        </div>
        
        {filteredIngredients.length > 0 ? (
          <div className="relative group/table">
            {/* Scroll Buttons */}
            <div className="absolute right-4 bottom-4 flex flex-col gap-2 z-40 opacity-0 group-hover/table:opacity-100 transition-opacity">
              <div className="flex gap-2">
                <button 
                  onClick={() => scrollTable('left')}
                  className="w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-blue-600 hover:text-white transition-all active:scale-95"
                  title="เลื่อนซ้าย"
                >
                  <ChevronLeft size={20} />
                </button>
                <button 
                  onClick={() => scrollTable('right')}
                  className="w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-blue-600 hover:text-white transition-all active:scale-95"
                  title="เลื่อนขวา"
                >
                  <ChevronRight size={20} />
                </button>
              </div>
              <div className="flex gap-2">
                <button 
                  onClick={() => scrollTable('up')}
                  className="w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-blue-600 hover:text-white transition-all active:scale-95"
                  title="เลื่อนขึ้น"
                >
                  <ChevronUp size={20} />
                </button>
                <button 
                  onClick={() => scrollTable('down')}
                  className="w-10 h-10 rounded-full bg-white/90 backdrop-blur shadow-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-blue-600 hover:text-white transition-all active:scale-95"
                  title="เลื่อนลง"
                >
                  <ChevronDown size={20} />
                </button>
              </div>
            </div>

            <div 
              ref={tableContainerRef}
              className="isolate overflow-auto max-h-[480px] relative scrollbar-thin border-t border-[#E4EFEF]"
            >
              <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20 shadow-sm">
                <tr className="bg-[#2D4A49] border-b border-[#1E3A39] text-[10px] md:text-[11px] text-white font-semibold whitespace-nowrap tracking-wide">
                  <th className="px-3 py-2 bg-[#2D4A49] sticky left-0 z-30 border-r border-[#3D6B69]/70 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] w-[260px] max-w-[260px]">สินค้า</th>
                  {activeDepartment === 'All' && <th className="px-2 py-2 text-center bg-[#2D4A49] border-r border-[#3D6B69]/70 w-[80px]">แผนก</th>}
                  <th className="px-2 py-2 text-center bg-[#2D4A49] border-r border-[#3D6B69]/70 w-[100px]">คงเหลือล่าสุด</th>
                  <th className="px-2 py-2 text-center bg-[#2D4A49] border-r border-[#3D6B69]/70 w-[80px]">ขั้นต่ำ</th>
                  <th className="px-3 py-2 text-right bg-[#2D4A49] w-[100px]">อัปเดตล่าสุด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EFEF] text-[11px] md:text-[12px] text-[#2D4A49]">
                {filteredIngredients.map(item => {
                  const record = latestStock[item.id];
                  const isOut = record.stock === 0;
                  const isLow = record.stock > 0 && record.stock < item.minStock;
                  
                  return (
                    <tr key={item.id} className="hover:bg-[#F4F9F8] transition-colors group">
                      <td className="px-3 py-2 sticky left-0 z-10 bg-white group-hover:bg-[#F4F9F8] border-r border-[#E4EFEF] shadow-[2px_0_5px_-2px_rgba(0,0,0,0.05)] w-[260px] max-w-[260px]">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-lg overflow-hidden bg-[#F0F5F4] border border-[#D4E4E3] shrink-0">
                            {item.image ? (
                              <img src={item.image} alt={item.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center"><ShoppingCart size={12} className="text-[#A8BCBB]"/></div>
                            )}
                          </div>
                          <div className="min-w-0 pr-2">
                            <p className="font-semibold text-[11px] md:text-[12px] text-[#2D4A49] truncate" title={item.name}>{item.name}</p>
                            <p className="text-[10px] md:text-[11px] text-[#6B8F8E] truncate" title={item.brand || '-'}>{item.brand || '-'}</p>
                          </div>
                        </div>
                      </td>
                      {activeDepartment === 'All' && (
                        <td className="px-2 py-2 text-center">
                          <span className={cn(
                            "px-1.5 py-0.5 rounded text-[9.5px] md:text-[10.5px] font-bold uppercase whitespace-nowrap shrink-0",
                            item.department === 'Bar' ? "bg-orange-50 text-orange-600 border border-orange-100" : "bg-pink-50 text-pink-600 border border-pink-100"
                          )}>
                            {item.department}
                          </span>
                        </td>
                      )}
                      <td className="px-2 py-2 text-center tabular-nums">
                        <span className={cn(
                          "px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold border whitespace-nowrap shrink-0 tabular-nums",
                          isOut ? "bg-red-50 text-red-700 border-red-200" : 
                          isLow ? "bg-orange-50 text-orange-700 border-orange-200" :
                          "bg-green-50 text-green-700 border-green-200"
                        )}>
                          {record.stock} {item.unit}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-center text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                        {item.minStock}
                      </td>
                      <td className="px-3 py-2 text-[10px] md:text-[11px] text-[#6B8F8E] text-right whitespace-nowrap tabular-nums">
                        {record.date === format(new Date(), 'yyyy-MM-dd') ? 'วันนี้' : record.date}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="p-12 text-center flex flex-col items-center justify-center">
            <div className="w-16 h-16 bg-[#F0F5F4] rounded-full flex items-center justify-center mb-4">
              <CheckCircle2 size={32} className="text-[#A8BCBB]" />
            </div>
            <h4 className="text-[10px] md:text-[11px] text-[#2D4A49] font-bold mb-1">ไม่มีรายการในหมวดหมู่นี้</h4>
            <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">
              {activeFilter === 'needsAttention' ? 'สต็อกสินค้าอยู่ในเกณฑ์ปกติ ไม่มีรายการสินค้าที่ต่ำกว่าเกณฑ์ขั้นต่ำในขณะนี้' : 'ไม่พบรายการสินค้าที่ตรงกับเงื่อนไขที่เลือก'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
