/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  Ingredient,
  StockRecord,
  ReceivingRecord,
  LogEntry,
  AppPermissions,
  WasteLogEntry,
  RnDReportEntry,
  Branch,
  StockCorrectionRequest,
  StockCorrectionItem,
  StockSubmitChangeItem,
  canAccessProdCalc,
  canAccessHelloCrenn,
  canAccessLeavePortal,
  canAccessSop,
  canAccessPaySnap,
} from './types';
import {
  PagePermission,
  RoleTemplateMap,
  getCachedRoleTemplates,
  normalizeRoleTemplatesMap,
  canViewPage,
  canEditPage,
  isReadOnlyPage,
  canAccessTab,
  getPermissionLevel,
  getFirstAccessibleRoute,
} from './utils/permissions';
import { IngredientForm } from './components/IngredientForm';
import { StockTable } from './components/StockTable';
import { LoginForm, UserRole } from './components/LoginForm';
import { Dashboard } from './components/Dashboard';
import { BarReceiving } from './components/BarReceiving';
import { DailyStockCount } from './components/DailyStockCount';
import { AuditLog } from './components/AuditLog';
import { BarChecklist } from './components/BarChecklist';
import { BakeryChecklist } from './components/BakeryChecklist';
import { BakeryPlan } from './components/BakeryPlan';
import { BakeryPlanHistory } from './components/BakeryPlanHistory';
import { BarWasteReport } from './components/BarWasteReport';
import { WasteReport } from './components/WasteReport';
import { MaintenanceReport } from './components/MaintenanceReport';
import { PurchasingReport } from './components/PurchasingReport';
import { OrderedItemsReport } from './components/OrderedItemsReport';
import { UserSettings } from './components/UserSettings';
import { DailySalesRecord } from './components/DailySalesRecord';
import { DailyBakeryRecord } from './components/DailyBakeryRecord';
import { Plus, AlertCircle, X, MapPin, Calendar, ChevronLeft, ChevronRight, Download, Coffee, Check, LogOut, Undo, Redo, LayoutDashboard, TableProperties, FileUp, FileDown, Printer, ChevronDown, PackageCheck, ClipboardCheck, Home, RotateCcw, History, ClipboardList, Trash2, FileText, ShoppingCart, ChefHat, Settings, Package, ChevronUp, Pencil, Bell, Upload, Save, CheckCircle2, Loader2, UtensilsCrossed, Image as ImageIcon } from 'lucide-react';
import { startOfWeek, addWeeks, subWeeks, subDays, addDays, format, differenceInDays } from 'date-fns';
import { th } from 'date-fns/locale';
import { cn, generateUUID, isValidUUID } from './lib/utils';
import { supabase } from './lib/supabase';
import { DEFAULT_LINE_NOTIFY_SETTINGS, sendLineNotification } from './lib/lineNotify';
import { DEFAULT_DISCORD_NOTIFY_SETTINGS, sendDiscordNotification } from './lib/discordNotify';
import { DEFAULT_TELEGRAM_NOTIFY_SETTINGS, TELEGRAM_STORAGE_KEY } from './lib/telegramNotify';
import { freeUpLocalStorageSpace } from './utils/safeStorage';
import { useObsoleteIngredients, isIngredientActive, reconcileObsoleteMapFromDb } from './utils/obsoleteIngredients';
import { computeStockTableMatrix, getTodayDateKey, normalizeStockDepartment, roundStockQty, summarizeIngredientsStock } from './utils/stockStatus';
import {
  STOCK_CORRECTION_SETTING_KEY,
  fetchStockCorrectionRequests,
  getStockCorrectionLocalKey,
  saveStockCorrectionRequests,
} from './utils/stockCorrections';

import { Logo } from './components/Logo';
import { HomeScreen } from './components/HomeScreen';
import { BottomNav } from './components/BottomNav';
import { TopNav } from './components/TopNav';
import { SupabaseStatusBar } from './components/SupabaseStatusBar';
import { ProdCalcApp } from './components/prodcalc/ProdCalcApp';
import { HelloCrennApp } from './components/hellocrenn/HelloCrennApp';
import { GlobalAttendanceReminder } from './components/hellocrenn/GlobalAttendanceReminder';
import { LeavePortalApp } from './components/leaveportal/LeavePortalApp';
import { PaySnapApp } from './components/paysnap/PaySnapApp';
import { SopApp } from './components/sop/SopApp';
import { LeaveRequestModal } from './components/LeaveRequestModal';
import { exportElementToPng, SaveButton, useSaveState } from './components/ui';

// Initial data from user request
const INITIAL_INGREDIENTS: Ingredient[] = [
  // Coffee
  { id: '1', name: 'Everyday Blend (Medium Roast)', brand: 'MOTMOT', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Coffee', minStock: 2, minOrder: 5, unit: 'ถุง', supplier: 'MOTMOT', image: 'https://picsum.photos/seed/coffee1/200/200' },
  { id: '2', name: 'Colombia Santander Supremo (Medium)', brand: 'Royce Roaster', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Coffee', minStock: 4, minOrder: 5, unit: 'ถุง', supplier: 'Royce Roaster', image: 'https://picsum.photos/seed/coffee2/200/200' },
  { id: '3', name: 'Brazil Santos (Medium to Dark)', brand: 'Royce Roaster', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Coffee', minStock: 6, minOrder: 6, unit: 'ถุง', supplier: 'Royce Roaster', image: 'https://picsum.photos/seed/coffee3/200/200' },

  // Milk & Dairy
  { id: '4', name: 'นมรสจืด Meiji Ray', brand: 'Meiji Ray', sizePerUnit: '2L x 1 ขวด', department: 'Bar', category: 'Milk & Dairy', minStock: 6, minOrder: 8, unit: 'ขวด', supplier: 'Makro', image: 'https://picsum.photos/seed/milk1/200/200' },
  { id: '5', name: 'นมรสจืด Meiji ฝาน้ำเงิน', brand: 'Meiji', sizePerUnit: '2L x 1 ขวด', department: 'Bar', category: 'Milk & Dairy', minStock: 3, minOrder: 3, unit: 'ขวด', supplier: 'Makro', image: 'https://picsum.photos/seed/milk2/200/200' },
  { id: '6', name: 'นมโอ๊ต Oatside', brand: 'OATSIDE', sizePerUnit: 'ยกลัง 1L x 6 กล่อง', department: 'Bar', category: 'Milk & Dairy', minStock: 3, minOrder: 1, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/oatmilk/200/200' },
  { id: '7', name: 'นมอัลมอนด์ 137 Degrees สูตรดั้งเดิม', brand: '137 Degrees', sizePerUnit: '1 กล่อง', department: 'Bar', category: 'Milk & Dairy', minStock: 0, minOrder: 1, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/almondmilk/200/200' },
  { id: '8', name: 'ครีมเทียม คอฟฟี่เมต', brand: 'Coffeemate', sizePerUnit: 'ยกลัง 1kg x 12 ถุง', department: 'Bar', category: 'Milk & Dairy', minStock: 4, minOrder: 1, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/creamer/200/200' },
  { id: '9', name: 'นมข้นหวาน ตรามะลิ', brand: 'Mali', sizePerUnit: 'ยกลัง 2kg x 8 ถุง', department: 'Bar', category: 'Milk & Dairy', minStock: 4, minOrder: 1, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/condensedmilk/200/200' },
  { id: '10', name: 'นมข้นจืด Carnation สูตรเข้มข้น Extra', brand: 'Carnation', sizePerUnit: 'ยกลัง 1L x 12 กล่อง', department: 'Bar', category: 'Milk & Dairy', minStock: 8, minOrder: 12, unit: 'กล่อง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/evaporatedmilk/200/200' },

  // Syrups
  { id: '11', name: 'Monin Syrup (Roasted Hazelnut)', brand: 'MONIN', sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 1, minOrder: 1, unit: 'ขวด', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/syruphazelnut/200/200' },
  { id: '12', name: 'Monin Syrup (Caramel)', brand: 'MONIN', sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 1, minOrder: 1, unit: 'ขวด', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/syrupcaramel/200/200' },
  { id: '13', name: 'Monin Syrup (Peach)', brand: 'MONIN', sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 1, minOrder: 1, unit: 'ขวด', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/syruppeach/200/200' },
  { id: '14', name: 'Monin Syrup Fruit Mix (Yuzu)', brand: 'MONIN', sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 1, minOrder: 1, unit: 'ขวด', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/syrupyuzu/200/200' },
  { id: '15', name: 'Monin Syrup Fruit Mix (Passion Fruit)', brand: 'MONIN', sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 1, minOrder: 1, unit: 'ขวด', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/syruppassion/200/200' },
  { id: '16', name: 'Bickford น้ำเลมอน', brand: 'Bickfords', sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 1, minOrder: 2, unit: 'ขวด', supplier: 'Tops', image: 'https://picsum.photos/seed/lemonjuice/200/200' },
  { id: '17', name: 'น้ำเชื่อมละลายเร็ว มิตรผล', brand: 'Mitr Phol', sizePerUnit: 'ยกลัง 800ml x 12 ถุง', department: 'Bar', category: 'Syrups', minStock: 5, minOrder: 1, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/syrupclear/200/200' },
  { id: '18', name: 'ซอสคาราเมล Topping ตรา Juniper', brand: "Juniper's", sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 4, minOrder: 4, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/saucecaramel/200/200' },
  { id: '19', name: 'ซอสช็อคโกแลต Topping Hot fudge ตรา Juniper', brand: "Juniper's", sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 3, minOrder: 3, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/saucechoco/200/200' },
  { id: '20', name: 'น้ำผึ้ง', brand: '-', sizePerUnit: '1 ขวด', department: 'Bar', category: 'Syrups', minStock: 0, minOrder: 1, unit: 'ขวด', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/honey/200/200' },

  // Powders
  { id: '21', name: 'ผงโกโก้ Ghana', brand: 'X2O', sizePerUnit: '500g x 1 ถุง', department: 'Bar', category: 'Powders', minStock: 10, minOrder: 20, unit: 'ถุง', supplier: 'Unknown', image: 'https://picsum.photos/seed/cocoa/200/200' },
  { id: '22', name: 'ผงมัชฉะ สำหรับตี Clear (Okumidori)', brand: '-', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Powders', minStock: 4, minOrder: 4, unit: 'ถุง', supplier: 'Unknown', image: 'https://picsum.photos/seed/matchaclear/200/200' },
  { id: '23', name: 'ผงมัชฉะ สำหรับตี นม (Latte) (Purist)', brand: 'Peace Oriental Teahouse', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Powders', minStock: 4, minOrder: 4, unit: 'ถุง', supplier: 'Unknown', image: 'https://picsum.photos/seed/matchalatte/200/200' },
  { id: '24', name: 'ผงโฮจิฉะ Medium Firing', brand: 'Peace Oriental Teahouse', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Powders', minStock: 0, minOrder: 1, unit: 'ถุง', supplier: 'Unknown', image: 'https://picsum.photos/seed/hojicha1/200/200' },
  { id: '25', name: 'ผงโฮจิฉะ Low Firing', brand: 'Peace Oriental Teahouse', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Powders', minStock: 0, minOrder: 1, unit: 'ถุง', supplier: 'Unknown', image: 'https://picsum.photos/seed/hojicha2/200/200' },
  { id: '26', name: 'ผงชาไทย ตรามือ ถุงแดง', brand: 'ChaTraMue', sizePerUnit: 'ยกลัง x 12 ถุง', department: 'Bar', category: 'Powders', minStock: 6, minOrder: 1, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/thaiteared/200/200' },
  { id: '27', name: 'ผงชาดำ ตรามือ ถุงเหลือง', brand: 'ChaTraMue', sizePerUnit: '1 ถุง', department: 'Bar', category: 'Powders', minStock: 3, minOrder: 3, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/thaiteayellow/200/200' },
  { id: '28', name: 'ผงชาใต้ (ชาปักษ์ใต้)', brand: 'Cha Pak Tai', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Powders', minStock: 3, minOrder: 5, unit: 'ถุง', supplier: 'Unknown', image: 'https://picsum.photos/seed/southerntea/200/200' },
  { id: '29', name: 'ผงชาเข้มข้น Nestea', brand: 'Nestea', sizePerUnit: 'ยกลัง 200g x 12 ถุง', department: 'Bar', category: 'Powders', minStock: 4, minOrder: 1, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/nestea/200/200' },
  { id: '30', name: 'ผงชาพีช Bon café', brand: 'Boncafe', sizePerUnit: '1kg x 1 ถุง', department: 'Bar', category: 'Powders', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/peachtea/200/200' },

  // Others (Beverages)
  { id: '31', name: 'น้ำมะพร้าว Coco max', brand: 'Cocomax', sizePerUnit: 'ยกลัง 350ml x 24 ขวด', department: 'Bar', category: 'Others', minStock: 10, minOrder: 24, unit: 'ขวด', supplier: 'Makro', image: 'https://picsum.photos/seed/coconutoil/200/200' },
  { id: '32', name: 'โซดาสิงห์', brand: 'Singha', sizePerUnit: 'ยกลัง x 24 ขวด', department: 'Bar', category: 'Others', minStock: 10, minOrder: 24, unit: 'ขวด', supplier: 'Makro', image: 'https://picsum.photos/seed/soda/200/200' },
  { id: '33', name: 'น้ำช่อดอกมะพร้าว Ha-Young', brand: 'Hayoung', sizePerUnit: 'ยกลัง x 28 ขวด', department: 'Bar', category: 'Others', minStock: 8, minOrder: 28, unit: 'ขวด', supplier: 'Unknown', image: 'https://picsum.photos/seed/coconutflower/200/200' },
  { id: '34', name: 'Malee น้ำส้มเขียวหวาน พาสเจอร์ไรซ์', brand: 'Malee', sizePerUnit: '2 กล่อง', department: 'Bar', category: 'Others', minStock: 0, minOrder: 2, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/orangejuice/200/200' },
  { id: '35', name: 'TIPCO น้ำส้ม Squeeze Shogun', brand: 'TIPCO', sizePerUnit: '2 กล่อง', department: 'Bar', category: 'Others', minStock: 0, minOrder: 2, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/tipco/200/200' },
  { id: '36', name: 'Brook เนื้อ พีชในน้ำเชื่อม', brand: 'Brook', sizePerUnit: '1 กระป๋อง', department: 'Bar', category: 'Others', minStock: 1, minOrder: 2, unit: 'กระป๋อง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/cannedpeach/200/200' },
  { id: '37', name: 'น้ำแร่ออร่า', brand: 'Aura', sizePerUnit: '1 แพ็ค x 8 ขวด', department: 'Bar', category: 'Others', minStock: 12, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/mineralwater/200/200' },

  // Packaging
  { id: '38', name: 'แก้วร้อน 8 Oz.', brand: '-', sizePerUnit: '1 แถว / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 3, minOrder: 10, unit: 'แถว', supplier: 'Unknown', image: 'https://picsum.photos/seed/cup8oz/200/200' },
  { id: '39', name: 'ฝาแก้วร้อน 8 Oz.', brand: '-', sizePerUnit: '1 แถว / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 3, minOrder: 10, unit: 'แถว', supplier: 'Unknown', image: 'https://picsum.photos/seed/lid8oz/200/200' },
  { id: '40', name: 'แก้ว 12 Oz.', brand: 'PET', sizePerUnit: '1 แถว / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 15, minOrder: 30, unit: 'แถว', supplier: 'Unknown', image: 'https://picsum.photos/seed/cup12oz/200/200' },
  { id: '41', name: 'ฝาแก้ว 12 Oz.', brand: '-', sizePerUnit: '1 แถว / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 15, minOrder: 30, unit: 'แถว', supplier: 'Unknown', image: 'https://picsum.photos/seed/lid12oz/200/200' },
  { id: '42', name: 'แก้ว 16 Oz.', brand: 'FC', sizePerUnit: '1 แถว / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 15, minOrder: 30, unit: 'แถว', supplier: 'Unknown', image: 'https://picsum.photos/seed/cup16oz/200/200' },
  { id: '43', name: 'ฝาแก้ว 16 Oz.', brand: '-', sizePerUnit: '1 แถว / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 15, minOrder: 30, unit: 'แถว', supplier: 'Unknown', image: 'https://picsum.photos/seed/lid16oz/200/200' },
  { id: '44', name: 'หลอดร้อน', brand: '-', sizePerUnit: '1 แพ็ค / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 1, minOrder: 3, unit: 'แพ็ค', supplier: 'Shopee', image: 'https://picsum.photos/seed/strawhot/200/200' },
  { id: '45', name: 'หลอด 6 mm', brand: '-', sizePerUnit: '1 แพ็ค / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 10, minOrder: 16, unit: 'แพ็ค', supplier: 'Shopee', image: 'https://picsum.photos/seed/straw6mm/200/200' },
  { id: '46', name: 'หลอด 8 mm', brand: '-', sizePerUnit: '1 แพ็ค / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 10, minOrder: 16, unit: 'แพ็ค', supplier: 'Shopee', image: 'https://picsum.photos/seed/straw8mm/200/200' },
  { id: '47', name: 'ขวดแยกน้ำแบบเหลี่ยม 250 ml', brand: '-', sizePerUnit: '1 แพ็ค / 150 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 1, minOrder: 3, unit: 'แพ็ค', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/bottle250/200/200' },
  { id: '48', name: 'ถุงใส่แก้วน้ำ สายเดี่ยว', brand: '-', sizePerUnit: '100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 1, minOrder: 3, unit: 'แพ็ค', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/bag1/200/200' },
  { id: '49', name: 'ถุงใส่แก้วน้ำ คู่', brand: '-', sizePerUnit: '100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 1, minOrder: 3, unit: 'แพ็ค', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/bag2/200/200' },
  { id: '50', name: 'แก้วน้ำพลาสติกสำหรับลูกค้า 6 oz', brand: '-', sizePerUnit: '1 ลัง / 40 แพ็ค', department: 'Bar', category: 'Packaging', minStock: 5, minOrder: 1, unit: 'ลัง', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/cup6oz/200/200' },
  { id: '51', name: 'ช้อนไม้', brand: '-', sizePerUnit: '1 แพ็ค / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 20, minOrder: 20, unit: 'แพ็ค', supplier: 'Shopee', image: 'https://picsum.photos/seed/spoon/200/200' },
  { id: '52', name: 'กล่อง Bakery เค้กเดียว สี Matcha', brand: '-', sizePerUnit: '40 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 20, minOrder: 20, unit: 'แพ็ค', supplier: 'Boxlicious', image: 'https://picsum.photos/seed/boxmatcha1/200/200' },
  { id: '53', name: 'กล่อง Bakery Snack XS สี Matcha', brand: '-', sizePerUnit: '40 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 20, minOrder: 20, unit: 'แพ็ค', supplier: 'Boxlicious', image: 'https://picsum.photos/seed/boxmatchaxs/200/200' },
  { id: '54', name: 'กระดาษรองในกล่องขนม Bakery', brand: '-', sizePerUnit: '100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 20, minOrder: 20, unit: 'แพ็ค', supplier: 'Shopee', image: 'https://picsum.photos/seed/paperbakery/200/200' },
  { id: '55', name: 'กล่อง Bakery Snack L สี Matcha', brand: '-', sizePerUnit: '40 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 20, minOrder: 20, unit: 'แพ็ค', supplier: 'Boxlicious', image: 'https://picsum.photos/seed/boxmatchal/200/200' },
  { id: '56', name: 'ถุงขนมปังคราฟท์ เบอร์ 8', brand: '-', sizePerUnit: '50 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 2, minOrder: 4, unit: 'แพ็ค', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/kraftbag8/200/200' },
  { id: '57', name: 'ถุงกระดาษใส่ Bakery', brand: '-', sizePerUnit: '1 แพ็ค / 100 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 10, minOrder: 20, unit: 'แพ็ค', supplier: 'Shopee', image: 'https://picsum.photos/seed/paperbagbakery/200/200' },
  { id: '58', name: 'ถุงหิ้วใส LL 12" x 20"', brand: '-', sizePerUnit: '20 แพ็ค / 10 kg', department: 'Bar', category: 'Packaging', minStock: 10, minOrder: 20, unit: 'แพ็ค', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/bagll1220/200/200' },
  { id: '59', name: 'ถุงหิ้วใส LL 8" x 16"', brand: '-', sizePerUnit: '20 แพ็ค / 10 kg', department: 'Bar', category: 'Packaging', minStock: 10, minOrder: 20, unit: 'แพ็ค', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/bagll816/200/200' },
  { id: '60', name: 'ถุงหิ้วใส LL 15" x 22"', brand: '-', sizePerUnit: '20 แพ็ค / 10 kg', department: 'Bar', category: 'Packaging', minStock: 0, minOrder: 2, unit: 'แพ็ค', supplier: 'ตี๋ผลไม้ดอง', image: 'https://picsum.photos/seed/bagll1522/200/200' },
  { id: '61', name: 'ถุงมือยางสำหรับหยิบขนม size M', brand: '-', sizePerUnit: '1 กล่อง', department: 'Bar', category: 'Packaging', minStock: 2, minOrder: 4, unit: 'กล่อง', supplier: 'Shopee', image: 'https://picsum.photos/seed/glovesm/200/200' },
  { id: '62', name: 'ถุงซิปใส (ใส่น้ำแข็ง)', brand: '-', sizePerUnit: '1 แพ็ค / 175 ชิ้น', department: 'Bar', category: 'Packaging', minStock: 0, minOrder: 1, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/zipbag/200/200' },

  // Supplies
  { id: '63', name: 'กระดาษ POS', brand: '-', sizePerUnit: '1 ม้วน', department: 'Bar', category: 'Supplies', minStock: 10, minOrder: 20, unit: 'ม้วน', supplier: 'Shopee', image: 'https://picsum.photos/seed/pospaper/200/200' },
  { id: '64', name: 'พลาสติก wrap ใส ยี่ห้อ ARO', brand: 'ARO', sizePerUnit: '-', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 0, unit: 'ม้วน', supplier: 'Makro', image: 'https://picsum.photos/seed/wrap/200/200' },
  { id: '65', name: 'Sticker Crenn', brand: '-', sizePerUnit: '-', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 0, unit: '-', supplier: 'แซน', image: 'https://picsum.photos/seed/sticker/200/200' },
  { id: '66', name: 'ถุงขยะดำใหญ่ 28"x36"', brand: '-', sizePerUnit: '-', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 0, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/trashbagbig/200/200' },
  { id: '67', name: 'ถุงขยะห้องน้ำ 18"x20"', brand: '-', sizePerUnit: '-', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 0, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/trashbagsmall/200/200' },
  { id: '68', name: 'ถุงใส่กากกาแฟ', brand: '-', sizePerUnit: '-', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 0, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/coffeebag/200/200' },
  { id: '69', name: 'กระดาษชำระ 24 ม้วน (ห้องน้ำ) Zilk', brand: 'Zilk', sizePerUnit: '1 แพ็ค / 24 ม้วน', department: 'Bar', category: 'Supplies', minStock: 6, minOrder: 1, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/toiletpaper/200/200' },
  { id: '70', name: 'กระดาษเช็ดปาก 33x33 ซม. สีน้ำตาล ARO', brand: 'ARO', sizePerUnit: '1 แพ็ค / 500 แผ่น', department: 'Bar', category: 'Supplies', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/napkin/200/200' },
  { id: '71', name: 'โฟมล้างมือ Kirei', brand: 'Kirei', sizePerUnit: 'ยกแพ็ค 200ml x 2 ถุง', department: 'Bar', category: 'Supplies', minStock: 1, minOrder: 1, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/handsoap/200/200' },
  { id: '72', name: 'น้ำยาล้างจาน ซันไลท์', brand: 'Sunlight', sizePerUnit: '3.2L / แกลอน', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 1, unit: 'แกลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/dishsoap/200/200' },
  { id: '73', name: 'น้ำยาซักผ้า ARO', brand: 'ARO', sizePerUnit: '3.5L / แกลอน', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 1, unit: 'แกลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/detergent/200/200' },
  { id: '74', name: 'น้ำยาล้างห้องน้ำ Vixol', brand: 'Vixol', sizePerUnit: 'ยกแพ็ค 900ml x 3 ขวด', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 0, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/toiletcleaner/200/200' },
  { id: '75', name: 'น้ำยาทำความสะอาดพื้น ARO', brand: 'ARO', sizePerUnit: '5.2L / แกลอน', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 1, unit: 'แกลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/floorcleaner/200/200' },
  { id: '76', name: 'น้ำยาเช็ดกระจก Mr.Muscle', brand: 'Mr.Muscle', sizePerUnit: '5L / แกลอน', department: 'Bar', category: 'Supplies', minStock: 0, minOrder: 1, unit: 'แกลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/glasscleaner/200/200' },
  { id: '77', name: 'ฟองน้ำล้างจาน Scotch Brite', brand: 'Scotch Brite', sizePerUnit: 'ยกแพ็ค x 3 ชิ้น', department: 'Bar', category: 'Supplies', minStock: 1, minOrder: 1, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/sponge/200/200' },
  { id: '78', name: 'ผ้าฟองน้ำอเนกประสงค์ Scotch Brite', brand: 'Scotch Brite', sizePerUnit: 'ยกแพ็ค x 4 ชิ้น', department: 'Bar', category: 'Supplies', minStock: 1, minOrder: 1, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/spongecloth/200/200' },
  { id: '79', name: 'เกลด เจลหอมปรับอากาศ', brand: 'Glade', sizePerUnit: 'ยกแพ็ค 180g x 3 ชิ้น', department: 'Bar', category: 'Supplies', minStock: 1, minOrder: 1, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/airfreshener/200/200' },
  { id: 'b-90852e', name: 'น้ำตาลทรายขาว', brand: 'ลิน', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 1, minOrder: 1, unit: 'กระสอบ', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-7d19dd', name: 'บลูเบอร์รี่ สด', brand: '-', sizePerUnit: '1 กล่อง (125กรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 5, minOrder: 1, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-1652b1', name: 'บลูเบอร์รี่ สด', brand: '-', sizePerUnit: '1 กล่อง (125กรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 5, minOrder: 1, unit: 'กล่อง', supplier: 'GO wholesale', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-cabfee', name: 'นม 5 ลิตร', brand: 'Meji', sizePerUnit: '1 แกลลอน (5ลิตร)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 2, minOrder: 3, unit: 'แกลลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-442051', name: 'นม 5 ลิตร', brand: 'Meji', sizePerUnit: '1 แกลลอน (5ลิตร)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 2, minOrder: 3, unit: 'แกลลอน', supplier: 'Meji', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-229c4f', name: 'White chocolate', brand: 'Tulip', sizePerUnit: '1 ถุง (2.5 กิโลกรัม)', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 3, unit: 'ถุง', supplier: 'GO wholesale,หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-684520', name: 'สตรอเบอรี่แช่แข็ง', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 4, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-76fc5e', name: 'บลูเบอร์รี่แช่แข็ง', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 2, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-4ae2ab', name: 'ราสเบอรี่แช่แข็ง', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-fc2009', name: 'ผักโขมแช่แข็ง', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 1, unit: 'ลัง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-dd891e', name: 'ไข่ไก่', brand: 'aro', sizePerUnit: '1 ลัง (30 ฟอง)', department: 'Bakery', category: 'เนื้อสัตว์และไข่ (Meats & Eggs)', minStock: 2, minOrder: 4, unit: 'ลัง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-4c3316', name: 'พริกจินดาเขียว', brand: 'aro', sizePerUnit: '1 กล่อง (300กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 3, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-7399b9', name: 'แป้ง T65', brand: 'Les Grands Moulins de Paris', sizePerUnit: '1 ถุง (25 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 3, minOrder: 5, unit: 'ถุง', supplier: 'AEP', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-543f0f', name: 'แป้ง T55', brand: 'Les Grands Moulins de Paris', sizePerUnit: '1 ถุง (25 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 3, minOrder: 5, unit: 'ถุง', supplier: 'AEP', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-93d7eb', name: 'แป้ง T45', brand: 'Les Grands Moulins de Paris', sizePerUnit: '1 ถุง (25 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 3, minOrder: 5, unit: 'ถุง', supplier: 'AEP', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-cd8786', name: 'แป้ง Wholewheat', brand: 'Moul-Bie', sizePerUnit: '1 ถุง (25 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 1, minOrder: 5, unit: 'ถุง', supplier: 'AEP', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0a7226', name: 'แป้ง Rye', brand: 'Moul-Bie', sizePerUnit: '1 ถุง (25 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 1, minOrder: 5, unit: 'ถุง', supplier: 'AEP', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f6672a', name: 'แป้งวีนัส', brand: 'NS Venus', sizePerUnit: '1 ถุง (25 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 1, minOrder: 5, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-7feed1', name: 'ชอคโกแลตแท่ง', brand: 'Barry', sizePerUnit: '1 กล่อง', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 5, unit: 'กล่อง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-baee5f', name: 'เนยก้อน 5 กิโลกรัม', brand: 'Anchor', sizePerUnit: '1 ก้อน (5 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 3, unit: 'ก้อน', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-03bf6b', name: 'เนยแผ่น', brand: 'Anchor', sizePerUnit: '1 แผ่น (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 2, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-5c7882', name: 'วิปครีม', brand: 'Debic', sizePerUnit: '1 ขวด (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 2, minOrder: 4, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-25e653', name: 'ชีสแผ่น', brand: 'Anchor', sizePerUnit: '1 แพ็ค (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 2, minOrder: 2, unit: 'แพ็ค', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a80054', name: 'ครีมชีส', brand: 'Anchor', sizePerUnit: '1 ก้อน (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 2, unit: 'ลัง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e40709', name: 'ชีสพาเมซาน (ตัวรอง)', brand: '-', sizePerUnit: '1 ก้อน (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 5, unit: 'ก้อน', supplier: 'AEP', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-57d248', name: 'ชีสพาเมซาน (ตัวหลัก)', brand: 'Belgioioso', sizePerUnit: '1 ก้อน (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 5, unit: 'ก้อน', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a8bbd9', name: 'แฮม', brand: 'หมูสองตัว', sizePerUnit: '1 แพ็ค (500 กรัม)', department: 'Bakery', category: 'เนื้อสัตว์และไข่ (Meats & Eggs)', minStock: 2, minOrder: 5, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-d5a1f9', name: 'เนยมีลเมทจืดใหญ่', brand: 'Mealmate', sizePerUnit: '1 ก้อน (5 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 3, unit: 'ก้อน', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a83d10', name: 'เนยมีลเมทเค็ม', brand: 'Mealmate', sizePerUnit: '1 กล่อง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 3, unit: 'ชิ้น', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e9abff', name: 'เจลาติน', brand: 'Mcgarrett', sizePerUnit: '1 ถุง (100 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 4, minOrder: 5, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-b0f92a', name: 'ผงซินนาม่อน', brand: 'aro', sizePerUnit: '1 ถุง (100 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-bee27b', name: 'เกลือ', brand: 'ปรุงทิพย์', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 4, minOrder: 5, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-4ad9d4', name: 'น้ำส้มสายชู', brand: 'อสร', sizePerUnit: '1 แกลลอน (5ลิตร)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'แกลลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-637137', name: 'เบกกิ้งโซดา', brand: 'Mcgarrett', sizePerUnit: '1 ถุง (100 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-6ed3cf', name: 'ผงฟู', brand: 'Mcgarrett', sizePerUnit: '1 ถุง (100 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-5dc216', name: 'แครกเก้อ', brand: 'Mcvities', sizePerUnit: '1 กล่อง', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 3, minOrder: 5, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-ce535d', name: 'เพคติน', brand: 'Apple', sizePerUnit: '1 กระปุก (250 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'กระปุก', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a8c533', name: 'ผงวุ้น', brand: 'นางเงือก', sizePerUnit: '1 ถุง (50กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-3d37b3', name: 'น้ำตาลไอซิ่ง', brand: 'ลิน', sizePerUnit: '1 ถุง (900กรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 3, minOrder: 1, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-980734', name: 'โกลเด้นไซรัป', brand: 'มิตรผล', sizePerUnit: '1 ถุง (800กรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 1, minOrder: 3, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-d1f771', name: 'น้ำตาลเบเกอรี่', brand: 'ลิน', sizePerUnit: '1 ถุง (1กิโลกรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 1, minOrder: 5, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-45642c', name: 'น้ำตาลทรายแดงเบเกอรี่', brand: 'มิตรผล', sizePerUnit: '1 ถุง (1กิโลกรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 3, minOrder: 0, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-2d7c33', name: 'น้ำตาลคาราเมล', brand: 'ลิน', sizePerUnit: '1 ถุง (1กิโลกรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 3, minOrder: 5, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0ea8dd', name: 'ผงมัทฉะ เกรดเบเกอรี่', brand: 'Kyoto', sizePerUnit: '1 ถุง (100กรัม)', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 3, minOrder: 5, unit: 'ถุง', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-80358e', name: 'ผงมัทฉะ เกรดพิธีการ ทำทาร์ต', brand: 'Peace Naturalist', sizePerUnit: 'N/A', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 3, unit: 'ถุง', supplier: 'Peace', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-ff33e4', name: 'พิสตาชิโอเม็ด', brand: '-', sizePerUnit: '1 ถุง (1กิโลกรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-252fe1', name: 'พิสตาชิโอเพสท์', brand: 'OLAM', sizePerUnit: '1 ถัง (1กิโลกรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 2, minOrder: 3, unit: 'ถัง', supplier: 'Shopee', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-173778', name: 'เออเกร Earl grey', brand: 'ตราชงชา88', sizePerUnit: '1 ถุง (200กรัม)', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-3c9670', name: 'ผงโกโก้', brand: 'Tulip', sizePerUnit: '1 ถุง (440กรัม)', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-8131ec', name: 'แป้งข้าวโพด', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 2, minOrder: 3, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-099693', name: 'งาดำ', brand: 'aro', sizePerUnit: '1 ถุง (500กรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-6af861', name: 'งาขาว', brand: 'aro', sizePerUnit: '1 ถุง (500กรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0f5399', name: 'อัลมอนป่น', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 4, minOrder: 5, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f0bdce', name: 'อัลมอนสไลด์', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 1, minOrder: 3, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-6df2d4', name: 'อัลมอนเต็มเมล็ด', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-6c0d8b', name: 'วอลนัท', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ถั่วและธัญพืช (Nuts & Seeds)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-8c062a', name: 'ลูกเกดดำ', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-6771c3', name: 'ลูกเกดทอง', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-ffa33a', name: 'แป้งอเนกประสงค์', brand: 'ตรา ว่าว', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 3, minOrder: 1, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-ae3065', name: 'แป้งเค้ก', brand: 'ตรา ว่าว', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 3, minOrder: 1, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-40d42e', name: 'น้ำเลมอน (หลัก)', brand: 'Ital lemon', sizePerUnit: '1 ขวด (200กรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 3, minOrder: 1, unit: 'ขวด', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-cdb977', name: 'น้ำเลมอน (รอง)', brand: 'Ital lemon', sizePerUnit: '1 ขวด (200กรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 3, minOrder: 1, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f5e7b1', name: 'เนื้อลิ้นจี่กระป๋อง', brand: 'มาลี', sizePerUnit: '1 กระป๋อง (565กรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 2, minOrder: 1, unit: 'กระป๋อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-d8a10e', name: 'เลมอนซันควิก', brand: 'ซันควิก', sizePerUnit: '1 ขวด (700กรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 3, minOrder: 1, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-ce32ca', name: 'ส้มซันควิก', brand: 'ซันควิก', sizePerUnit: '1 ขวด (700กรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 0, minOrder: 1, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-c3ffa3', name: 'วานิลลา Premium Vanilla flavor', brand: 'Mccormick', sizePerUnit: '1 ขวด (59กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 3, minOrder: 5, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-955df5', name: 'วานิลลา Vanilla bean paste', brand: 'Prova', sizePerUnit: '1 กระปุก (500 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 3, unit: 'กระปุก', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-4ebb4c', name: 'น้ำมันรำข้าว', brand: 'คิง', sizePerUnit: '1 แกลลอน (5ลิตร)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'แกลลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0717ed', name: 'สเปรย์น้ำมัน', brand: 'Bakels sprink', sizePerUnit: '1 กระป๋อง (450กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 1, unit: 'กระป๋อง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-d2e518', name: 'เนื้อบด', brand: 'ประกอบบีฟ', sizePerUnit: '1 แพ็ค (1 กิโลกรัม)', department: 'Bakery', category: 'เนื้อสัตว์และไข่ (Meats & Eggs)', minStock: 0, minOrder: 4, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-db7a5d', name: 'หัวหอม', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 2, unit: 'กิโลกรัม', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-9862d9', name: 'แครอท', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 2, unit: 'กิโลกรัม', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a02e9b', name: 'มะเขือเทศกระป๋อง', brand: 'Fiamma', sizePerUnit: '1 กระป๋อง (400กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 4, unit: 'กระป๋อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f69323', name: 'ไวน์แดง', brand: 'Lake ville', sizePerUnit: '1 ขวด (700กรัม)', department: 'Bakery', category: 'เครื่องดื่มแอลกอฮอล์ (Alcoholic Beverages)', minStock: 1, minOrder: 2, unit: 'ขวด', supplier: 'Lotus', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-37140d', name: 'ผงชูรส', brand: 'อายิโนะโมโตะ', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-014c16', name: 'โฮจิฉะ ใช้โรยตกแต่ง', brand: 'Kawami', sizePerUnit: '1 ถุง (100 กรัม)', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-b8dd10', name: 'โฮจิฉะ ใช้ทำganache', brand: 'Peace', sizePerUnit: 'N/A', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Peace', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-1ebed4', name: 'สีผสมอาหาร สีชมพู', brand: 'วินเนอร์', sizePerUnit: '1 ขวด (30กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f86b25', name: 'สีผสมอาหาร สีน้ำตาล', brand: 'วินเนอร์', sizePerUnit: '1 ขวด (30กรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 1, minOrder: 2, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-3e62c4', name: 'สีผสมอาหาร สีม่วง', brand: 'วินเนอร์', sizePerUnit: '1 ขวด (30กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-52071e', name: 'กลิ่นกุหลาบ', brand: 'The one', sizePerUnit: '1 ขวด (60กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ขวด', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f08366', name: 'Parsley พาร์สลีย์', brand: '-', sizePerUnit: '1 ถุง (50กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-25c5e8', name: 'นมผง', brand: 'Dairy rich', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 3, minOrder: 5, unit: 'ถุง', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-66a758', name: 'Trimoline ทรีโมลีน (inverted sugar)', brand: '-', sizePerUnit: '1 ถัง (11กิโลกรัม)', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 1, minOrder: 1, unit: 'ถัง', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-95f7d0', name: 'ดอกกุหลาบอบแห้ง', brand: '-', sizePerUnit: '1 ถุง (50กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 2, minOrder: 1, unit: 'ถุง', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-3ae1e7', name: 'ชาลาเวนเดอร์', brand: 'Guru tea', sizePerUnit: '1 ถุง (500กรัม)', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'Shopee', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-7d050f', name: 'ยีสสด', brand: 'SAF', sizePerUnit: '1 ก้อน (500กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 4, minOrder: 5, unit: 'ก้อน', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-d99cc6', name: 'ยีสแช่แข็ง', brand: 'SAF', sizePerUnit: '1 ถุง (3500กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 1, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f28f26', name: 'กาแฟสำเร็จรูป', brand: 'Nescafe', sizePerUnit: '1 ถุง (100กรัม)', department: 'Bakery', category: 'ช็อกโกแลตและชา (Chocolate & Tea)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e4b691', name: 'มิ๊กเบอรี่แช่แข็ง', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 4, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f3f3b7', name: 'แป้ง campagrain', brand: 'Moul-Bie', sizePerUnit: '1 ถุง (25 กิโลกรัม)', department: 'Bakery', category: 'แป้ง (Flours)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'AEP', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-c6ddcf', name: 'เลดี้ฟิงเก้อ', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'หนมตุน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-eb9b21', name: 'ดอกเกลือ', brand: 'salte', sizePerUnit: '1 ถัง (350 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 2, unit: 'ถัง', supplier: 'Shopee', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-4eb74e', name: 'อินทผาลัม', brand: 'fruit mania', sizePerUnit: 'N/A', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e68452', name: 'โกโก้บัตเตอร์', brand: 'Barry,callebaut', sizePerUnit: 'N/A', department: 'Bakery', category: 'ผลิตภัณฑ์นม (Dairy)', minStock: 1, minOrder: 3, unit: 'ถุง', supplier: 'AEP,นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a8cf79', name: 'พีชแช่แข็ง', brand: 'aro', sizePerUnit: '1 ถุง (1 กิโลกรัม)', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 4, minOrder: 1, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f5c26b', name: 'กรดมะนาว', brand: 'mcgarrett', sizePerUnit: 'N/A', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 1, minOrder: 3, unit: 'ถุง', supplier: 'Makro,นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-c14dd0', name: 'พริกชี้ฟ้าเขียว', brand: '-', sizePerUnit: '1 กล่อง (300 กรัม)', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 3, unit: 'กล่อง', supplier: 'makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-6557ac', name: 'หัวไหล่หมู', brand: '-', sizePerUnit: '1 กิโลกรัม', department: 'Bakery', category: 'เนื้อสัตว์และไข่ (Meats & Eggs)', minStock: 0, minOrder: 4, unit: 'กิโลกรัม', supplier: 'makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-9de563', name: 'น้ำส้ม', brand: 'กรีนการ์เด้น', sizePerUnit: '1 ขวด 1000 กรัม', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 1, minOrder: 2, unit: 'ขวด', supplier: 'makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-08e24c', name: 'น้ำมะนาว', brand: 'ฟ้าไทย', sizePerUnit: '1 ขวด 1000 กรัม', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 1, minOrder: 3, unit: 'ขวด', supplier: 'makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0cbcdc', name: 'ยี่หร่า', brand: 'aro', sizePerUnit: 'N/A', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f09149', name: 'ออริกาโน่', brand: 'aro', sizePerUnit: 'N/A', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0b12a0', name: 'กระเทียม', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-af9f45', name: 'มัสตาร์ด', brand: 'frenchs', sizePerUnit: 'N/A', department: 'Bakery', category: 'วัตถุดิบเสริม/เครื่องปรุง (Seasonings & Additives)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-d0041d', name: 'แตงกวาดอง', brand: 'ken', sizePerUnit: 'N/A', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: 'aep', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-74c0fc', name: 'เมเปิ้ลไซรัป', brand: 'emperial', sizePerUnit: 'N/A', department: 'Bakery', category: 'น้ำตาลและไซรัป (Sugar & Syrups)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-9ae9cb', name: 'ดาร์คช้อคโกแลต', brand: 'van houten', sizePerUnit: 'N/A', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f05a72', name: 'ไวท์ช้อคโกแลต', brand: 'van houten', sizePerUnit: 'N/A', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e49721', name: 'เลมอนสด', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-08676d', name: 'พีชเข้มข้น', brand: 'tenju', sizePerUnit: 'N/A', department: 'Bakery', category: 'ผลไม้ (Fruits)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-806615', name: 'สัปปะรดกระป๋อง', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-806575', name: 'เบคอนกรอบ', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'เนื้อสัตว์และไข่ (Meats & Eggs)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-cbd2f1', name: 'เหล้ารัม', brand: 'แสงโสม', sizePerUnit: 'N/A', department: 'Bakery', category: 'เครื่องดื่มแอลกอฮอล์ (Alcoholic Beverages)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-528436', name: 'เหล้าเบลิส', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'เครื่องดื่มแอลกอฮอล์ (Alcoholic Beverages)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a4e33d', name: 'เหล้ามาลีบู', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'เครื่องดื่มแอลกอฮอล์ (Alcoholic Beverages)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-8a5a77', name: 'เหล้าดาครัม', brand: 'captain morgan', sizePerUnit: 'N/A', department: 'Bakery', category: 'เครื่องดื่มแอลกอฮอล์ (Alcoholic Beverages)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e0dfb9', name: 'ลิ้นจี่กระป๋อง', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'อื่นๆ (Others)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e44936', name: 'ถุงมือพลาสติก (สีดำ)', brand: 'I glove', sizePerUnit: '1 กล่อง', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 1, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-86b53d', name: 'ถุงพลาสติกคลุมครัวซองค์', brand: 'Lucky packing', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 5, unit: 'แพ็ค', supplier: 'Shopee', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0d6906', name: 'ฟรอยด์ห่อเค้ก', brand: '-', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 2, minOrder: 5, unit: 'แพ็ค', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-1c8118', name: 'กระดาษห่อครัฟฟิน', brand: '-', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 5, unit: 'แพ็ค', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-6b7e94', name: 'ทิชชู่ม้วน', brand: 'Silk', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e5a492', name: 'ทิชชู่แผ่น', brand: 'aro', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-0a991f', name: 'พลาสติกแรป', brand: 'Supersave', sizePerUnit: '1 ม้วน', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'ม้วน', supplier: 'GO wholesale', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-f6c008', name: 'กระดาษไข', brand: 'aro pop-up', sizePerUnit: '1 กล่อง', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'กล่อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-4d399f', name: 'Glade เจลหอมปรับอากาศ', brand: 'Glade', sizePerUnit: '1 กระปุก', department: 'Bakery', category: 'ผลิตภัณฑ์ทำความสะอาด (Cleaning Supplies)', minStock: 1, minOrder: 3, unit: 'กระปุก', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-8e720b', name: 'ถุงมือเตาอบ (ยาง)', brand: '-', sizePerUnit: '1 คู่', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'คู่', supplier: 'Shopee', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-97d13d', name: 'ฟองน้ำ', brand: 'สก๊อตช์-ไบรต์', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-b5b143', name: 'แก๊สกระป๋อง', brand: 'Gazu กาซู่', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-1ca250', name: 'ผ้าเขียว ส้ม', brand: 'สก๊อตช์-ไบรต์', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 3, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-4d6109', name: 'สบู่ล้างมือ', brand: 'คิเรอิ', sizePerUnit: '1 ขวด', department: 'Bakery', category: 'ผลิตภัณฑ์ทำความสะอาด (Cleaning Supplies)', minStock: 1, minOrder: 3, unit: 'ขวด', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-1602ad', name: 'ไบกอน', brand: 'ไบกอน', sizePerUnit: '1 กระป๋อง', department: 'Bakery', category: 'ผลิตภัณฑ์ทำความสะอาด (Cleaning Supplies)', minStock: 1, minOrder: 3, unit: 'กระป๋อง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-9a8f2d', name: 'ถุงขยะ 30x40 นิ้ว 1กก.', brand: 'ฮีโร่', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 3, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-bbf9bd', name: 'ผ้าถูพื้น', brand: 'สก๊อตช์-ไบรต์', sizePerUnit: '1 แพ็ค', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-e9a8d0', name: 'น้ำยาซักผ้า', brand: 'Fineline', sizePerUnit: '1 ถุง (1.25ลิตร)', department: 'Bakery', category: 'ผลิตภัณฑ์ทำความสะอาด (Cleaning Supplies)', minStock: 1, minOrder: 2, unit: 'ถุง', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-504713', name: 'น้ำยาถูพื้น', brand: 'Magic clean', sizePerUnit: '1 แกลลอน (5ลิตร)', department: 'Bakery', category: 'ผลิตภัณฑ์ทำความสะอาด (Cleaning Supplies)', minStock: 1, minOrder: 2, unit: 'แกลลอน', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-3edb07', name: 'ถุงบีบ', brand: '-', sizePerUnit: '1 แพ็ค (50ใบ)', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 3, unit: 'แพ็ค', supplier: 'นิยมหวาน', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-677ee3', name: 'ถุงคลุมซาวโดว', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 1, minOrder: 2, unit: 'แพ็ค', supplier: 'Makro', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-ef66ff', name: 'ซองกันชื้น', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-a6a7a2', name: 'น้ำยาล้างจาน', brand: 'ซันไลต์', sizePerUnit: '1 ถุง (450 กรัม)', department: 'Bakery', category: 'ผลิตภัณฑ์ทำความสะอาด (Cleaning Supplies)', minStock: 1, minOrder: 5, unit: 'ลัง', supplier: 'Shopee', image: 'https://picsum.photos/seed/bakery/200/200' },
  { id: 'b-edde83', name: 'ไม้จิ้มฟัน', brand: '-', sizePerUnit: 'N/A', department: 'Bakery', category: 'บรรจุภัณฑ์/อุปกรณ์ (Packaging & Tools)', minStock: 0, minOrder: 0, unit: 'ชิ้น', supplier: '-', image: 'https://picsum.photos/seed/bakery/200/200' },
];

function AccessDeniedPage({
  onNavigate,
  pageName = 'หน้านี้',
  fallbackRoute = 'home',
  onLogout,
}: {
  onNavigate: (tab: any) => void;
  pageName?: string;
  fallbackRoute?: string;
  onLogout?: () => void;
}) {
  return (
    <div className="py-12 px-6 text-center bg-[#FAF8F5] min-h-[60vh] flex flex-col items-center justify-center rounded-2xl border border-brand-border m-4">
      <div className="w-14 h-14 rounded-full bg-status-danger-bg flex items-center justify-center mb-4 text-2xl shadow-xs">
        🔒
      </div>
      <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark mb-2">
        ไม่มีสิทธิ์เข้าถึงหน้านี้
      </h2>
      <p className="text-[10px] md:text-[11px] text-brand-muted max-w-sm leading-relaxed mb-6">
        คุณไม่มีสิทธิ์เข้าถึงหน้านี้ ({pageName}) ตามที่กำหนดใน User Security Settings กรุณาติดต่อ Admin หรือผู้จัดการหากต้องการสิทธิ์เข้าถึง
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {fallbackRoute && (
          <button
            type="button"
            onClick={() => onNavigate(fallbackRoute)}
            className="bg-brand-dark hover:bg-brand-dark-hover text-white border-0 rounded-[8px] px-5 min-h-[44px] md:min-h-0 md:h-[32px] text-[12px] md:text-[11px] font-semibold cursor-pointer shadow-xs transition-colors"
          >
            {fallbackRoute === 'home' ? 'กลับหน้าหลัก' : 'ไปยังหน้าที่เข้าถึงได้'}
          </button>
        )}
        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            className="bg-white hover:bg-brand-canvas text-brand-dark border border-brand-border rounded-[8px] px-4 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-semibold cursor-pointer shadow-xs transition-colors"
          >
            ออกจากระบบ
          </button>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<{ name: string; role: UserRole; permissions?: AppPermissions; branch?: 'Rayong' | 'Bangkok'; app?: string } | null>(null);
  const [roleTemplates, setRoleTemplates] = useState<RoleTemplateMap>(() => getCachedRoleTemplates());
  const [currentApp, setCurrentApp] = useState<'cafe' | 'prodcalc' | 'hellocrenn' | 'leaveportal' | 'sop' | 'paysnap'>('cafe');

  // Sync user object to cafe-user in localStorage so all components share the active branch
  useEffect(() => {
    if (user) {
      try {
        localStorage.setItem('cafe-user', JSON.stringify(user));
      } catch (e) {
        console.warn('Failed to save cafe-user to localStorage', e);
      }
    } else {
      try {
        localStorage.removeItem('cafe-user');
      } catch (e) {}
    }
  }, [user]);

  const currentLoadedBranchRef = React.useRef<string | null>(null);
  const obsoleteMap = useObsoleteIngredients(user?.branch || 'Rayong');

  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [importPreviewData, setImportPreviewData] = useState<Ingredient[] | null>(null);
  const [editingPreviewIngredientIdx, setEditingPreviewIngredientIdx] = useState<number | null>(null);
  const [stockImportPreviewData, setStockImportPreviewData] = useState<any | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [stockRecord, setStockRecord] = useState<StockRecord>({});
  const [history, setHistory] = useState<StockRecord[]>([]);
  const [future, setFuture] = useState<StockRecord[]>([]);
  const [receivingRecords, setReceivingRecords] = useState<ReceivingRecord[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [checklistRecords, setChecklistRecords] = useState<any[]>([]);
  const [wasteLogs, setWasteLogs] = useState<WasteLogEntry[]>([]);
  const [rndReports, setRnDReports] = useState<RnDReportEntry[]>([]);
  const [stockCorrectionRequests, setStockCorrectionRequests] = useState<StockCorrectionRequest[]>([]);
  const [auditStockInitialTab, setAuditStockInitialTab] = useState<'stockSubmit' | 'stockCorrections'>('stockSubmit');
  const [appToast, setAppToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [dbStatus, setDbStatus] = useState<'checking' | 'connected' | 'offline'>('checking');

  useEffect(() => {
    if (!appToast) return;
    const t = window.setTimeout(() => setAppToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [appToast]);

  // Stock View state (1day, 2days, 3days, week) - Default is 1day
  const [stockViewMode, setStockViewMode] = useState<'1day' | '2days' | '3days' | 'week'>('1day');
  const [stockWeek, setStockWeek] = useState<Date>(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [stockActiveChunkIdx, setStockActiveChunkIdx] = useState<number>(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const w = startOfWeek(today, { weekStartsOn: 1 });
    const diff = differenceInDays(today, w);
    return diff >= 0 && diff <= 6 ? diff : 0;
  });

  const [dateRange, setDateRange] = useState(() => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { start: today, end: today };
  });

  // 7 days of the current stock week
  const stockWeekDays = useMemo(() => {
    return Array.from({ length: 7 }).map((_, i) => {
      const d = addDays(stockWeek, i);
      return {
        date: d,
        dateStr: format(d, 'yyyy-MM-dd'),
        dayName: format(d, 'EEEE', { locale: th }),
        shortDate: format(d, 'd MMM yyyy', { locale: th }),
        shortDay: format(d, 'EEE d', { locale: th }),
      };
    });
  }, [stockWeek]);

  // Sync dateRange whenever stockViewMode, stockWeek, or stockActiveChunkIdx changes
  useEffect(() => {
    if (stockViewMode === '1day') {
      const idx = Math.min(Math.max(0, stockActiveChunkIdx), 6);
      const d = addDays(stockWeek, idx);
      setDateRange({ start: d, end: d });
    } else if (stockViewMode === '2days') {
      const startIdx = Math.min(Math.max(0, stockActiveChunkIdx * 2), 6);
      const startD = addDays(stockWeek, startIdx);
      const endD = addDays(stockWeek, Math.min(startIdx + 1, 6));
      setDateRange({ start: startD, end: endD });
    } else if (stockViewMode === '3days') {
      const startIdx = Math.min(Math.max(0, stockActiveChunkIdx * 3), 6);
      const startD = addDays(stockWeek, startIdx);
      const endD = addDays(stockWeek, Math.min(startIdx + 2, 6));
      setDateRange({ start: startD, end: endD });
    } else {
      // 'week'
      setDateRange({ start: stockWeek, end: addDays(stockWeek, 6) });
    }
  }, [stockViewMode, stockWeek, stockActiveChunkIdx]);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);
  const [activeTab, setActiveTab] = useState<'home' | 'dashboard' | 'barStock' | 'bakeryStock' | 'bakeryPlan' | 'barReceiving' | 'bakeryReceiving' | 'barDailyCount' | 'bakeryDailyCount' | 'logs' | 'barChecklist' | 'bakeryChecklist' | 'barWaste' | 'barWasteLog' | 'bakeryWasteLog' | 'checklistHistory' | 'barPurchasing' | 'orderedItems' | 'maintenanceReport' | 'userSettings' | 'leaveRequest'>('home');
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  
  // Stock Summary (Bar & Bakery) Save State
  const [isStockDirty, setIsStockDirty] = useState(false);
  const [isSavingStock, setIsSavingStock] = useState(false);
  const [justSavedStock, setJustSavedStock] = useState(false);

  // Daily Sales Unsaved Changes Prompt State
  const [isDailySalesDirty, setIsDailySalesDirty] = useState(false);
  const [showDailySalesUnsavedPrompt, setShowDailySalesUnsavedPrompt] = useState(false);
  const dailySalesHandlerRef = React.useRef<{
    hasUnsavedChanges: () => boolean;
    handleSave: () => Promise<boolean>;
    handleDiscard: () => void;
  } | null>(null);

  // Daily Bakery Unsaved Changes Prompt State
  const [isDailyBakeryDirty, setIsDailyBakeryDirty] = useState(false);
  const [showDailyBakeryUnsavedPrompt, setShowDailyBakeryUnsavedPrompt] = useState(false);
  const [pendingNavTab, setPendingNavTab] = useState<string | null>(null);
  const dailyBakeryHandlerRef = React.useRef<{
    hasUnsavedChanges: () => boolean;
    handleSave: () => Promise<boolean>;
    handleDiscard: () => void;
  } | null>(null);

  // Standard 4-state Save controllers for App-level modals
  const stockImportSave = useSaveState({ enableUnloadGuard: false });
  const ingredientImportSave = useSaveState({ enableUnloadGuard: false });
  const unsavedPromptSave = useSaveState({ enableUnloadGuard: false });

  // Tab Navigation Interceptor
  const executePendingNavigation = (target: string | null) => {
    if (!target) return;
    if (target.startsWith('__APP_')) {
      const appName = target.replace('__APP_', '').replace(/__/g, '') as any;
      setCurrentApp(appName);
    } else if (target === '__LOGOUT__') {
      setUser(null);
    } else {
      setActiveTab(target as any);
    }
  };

  const handleTabNavigate = (targetTab: string) => {
    if (activeTab === targetTab) return;

    if (
      activeTab === 'dailySales' && 
      (isDailySalesDirty || dailySalesHandlerRef.current?.hasUnsavedChanges())
    ) {
      setPendingNavTab(targetTab);
      setShowDailySalesUnsavedPrompt(true);
      return;
    }

    if (
      activeTab === 'dailyBakery' && 
      (isDailyBakeryDirty || dailyBakeryHandlerRef.current?.hasUnsavedChanges())
    ) {
      setPendingNavTab(targetTab);
      setShowDailyBakeryUnsavedPrompt(true);
      return;
    }

    setActiveTab(targetTab as any);
  };

  // App Switcher Interceptor
  const requestSwitchApp = (targetApp: 'cafe' | 'prodcalc' | 'hellocrenn' | 'leaveportal' | 'sop' | 'paysnap') => {
    if (currentApp === targetApp) return;

    if (
      currentApp === 'cafe' &&
      activeTab === 'dailySales' &&
      (isDailySalesDirty || dailySalesHandlerRef.current?.hasUnsavedChanges())
    ) {
      setPendingNavTab(`__APP_${targetApp}__`);
      setShowDailySalesUnsavedPrompt(true);
      return;
    }

    if (
      currentApp === 'cafe' &&
      activeTab === 'dailyBakery' &&
      (isDailyBakeryDirty || dailyBakeryHandlerRef.current?.hasUnsavedChanges())
    ) {
      setPendingNavTab(`__APP_${targetApp}__`);
      setShowDailyBakeryUnsavedPrompt(true);
      return;
    }

    setCurrentApp(targetApp);
  };

  // Logout Interceptor
  const handleLogout = () => {
    if (
      activeTab === 'dailySales' && 
      (isDailySalesDirty || dailySalesHandlerRef.current?.hasUnsavedChanges())
    ) {
      setPendingNavTab('__LOGOUT__');
      setShowDailySalesUnsavedPrompt(true);
      return;
    }

    if (
      activeTab === 'dailyBakery' && 
      (isDailyBakeryDirty || dailyBakeryHandlerRef.current?.hasUnsavedChanges())
    ) {
      setPendingNavTab('__LOGOUT__');
      setShowDailyBakeryUnsavedPrompt(true);
      return;
    }

    setUser(null);
  };

  // Proactively free up LocalStorage quota on app mount
  useEffect(() => {
    freeUpLocalStorageSpace();
  }, []);
  

  // Permission Helpers
  const hasPermission = (funcId: keyof AppPermissions | string) => {
    return canViewPage(user, funcId as string, roleTemplates);
  };

  const isReadOnly = (funcId: keyof AppPermissions | string) => {
    return isReadOnlyPage(user, funcId as string, roleTemplates);
  };

  useEffect(() => {
    const handleClickOutside = () => {
      if (isUserMenuOpen) setIsUserMenuOpen(false);
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [isUserMenuOpen]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);

  useEffect(() => {
    if (!user?.branch || currentLoadedBranchRef.current !== user.branch) return;
    try { 
      localStorage.setItem(`cafe-stock-record-${user.branch}`, JSON.stringify(stockRecord)); 
      if (user.branch === 'Rayong') {
        localStorage.setItem('cafe-stock-record', JSON.stringify(stockRecord)); 
      }
    } catch (e) { console.warn('localStorage error', e); }
  }, [stockRecord, user?.branch]);

  useEffect(() => {
    if (!user?.branch || currentLoadedBranchRef.current !== user.branch) return;
    try { 
      localStorage.setItem(`cafe-ingredients-v4-${user.branch}`, JSON.stringify(ingredients)); 
      if (user.branch === 'Rayong') {
        localStorage.setItem('cafe-ingredients-v4', JSON.stringify(ingredients)); 
      }
    } catch (e) { console.warn('localStorage error', e); }
  }, [ingredients, user?.branch]);

  useEffect(() => {
    const loadData = async () => {
      if (!user?.branch) return;
      const branch = user.branch;

      // Immediately clear state on branch change so previous branch data never leaks
      setIngredients([]);
      setStockRecord({});
      setReceivingRecords([]);
      setLogs([]);
      setChecklistRecords([]);
      setWasteLogs([]);
      setRnDReports([]);

      setDbStatus('checking');
      if (!supabase) {
        setDbStatus('offline');
        const savedIng = localStorage.getItem(`cafe-ingredients-v4-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-ingredients-v4') : null);
        setIngredients(savedIng ? JSON.parse(savedIng) : INITIAL_INGREDIENTS);
        const savedStock = localStorage.getItem(`cafe-stock-record-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-stock-record') : null);
        setStockRecord(savedStock ? JSON.parse(savedStock) : {});
        const savedRec = localStorage.getItem(`cafe-receiving-records-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-receiving-records') : null);
        setReceivingRecords(savedRec ? JSON.parse(savedRec) : []);
        const savedLogs = localStorage.getItem(`cafe-audit-logs-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-audit-logs') : null);
        setLogs(savedLogs ? JSON.parse(savedLogs) : []);
        const savedChecklist = localStorage.getItem(`cafe-checklist-records-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-checklist-records') : null);
        setChecklistRecords(savedChecklist ? JSON.parse(savedChecklist) : []);
        const savedWasteLogs = localStorage.getItem(`cafe-waste-logs-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-waste-logs') : null);
        setWasteLogs(savedWasteLogs ? JSON.parse(savedWasteLogs) : []);
        const savedRnD = localStorage.getItem(`cafe-rnd-reports-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-rnd-reports') : null);
        setRnDReports(savedRnD ? JSON.parse(savedRnD) : []);
        setIsLoading(false);
        currentLoadedBranchRef.current = branch;
        return;
      }

      try {
        const fetchAllStockRecords = async (branch: string) => {
          const allData: any[] = [];
          let page = 0;
          const pageSize = 1000;
          while (true) {
            const { data, error } = await supabase.from('stock_records')
              .select('*')
              .eq('branch', branch)
              .range(page * pageSize, (page + 1) * pageSize - 1);
            if (error) return { data: null, error };
            if (data) allData.push(...data);
            if (!data || data.length < pageSize) break;
            page++;
          }
          return { data: allData, error: null };
        };

        const [
          { data: ingredientsData, error: ingError },
          { data: stockData },
          { data: receivingData },
          { data: logsData },
          { data: checklistData },
          { data: rndData },
          { data: wasteData },
          { data: bakeryPlanDataList },
          { data: settingsData }
        ] = await Promise.all([
          supabase.from('ingredients').select('*').eq('branch', branch),
          fetchAllStockRecords(branch),
          supabase.from('receiving_records').select('*').eq('branch', branch).order('created_at', { ascending: false }).limit(200),
          supabase.from('audit_logs').select('*').eq('branch', branch).order('timestamp', { ascending: false }).limit(120),
          supabase.from('checklist_records').select('*').eq('branch', branch).order('timestamp', { ascending: false }).limit(120),
          supabase.from('rnd_reports').select('id, timestamp, date, menu_name_th, menu_name_en, product_looks, component, taste, flavor, taste_result, improvements, commenter_name, image_url, image_urls, recorder_name').eq('branch', branch).order('timestamp', { ascending: false }).limit(50),
          supabase.from('waste_logs').select('id, timestamp, date, department, ingredient_id, ingredient_name, quantity, unit, cause, solution, image_url, recorder_name').eq('branch', branch).order('timestamp', { ascending: false }).limit(100),
          supabase.from('bakery_plan_records').select('*').eq('branch', branch).order('week_key', { ascending: false }),
          supabase.from('app_settings').select('*').in('branch', [branch, 'GLOBAL'])
        ]);

        if (ingError) {
          console.warn("Supabase Fetch Error (Ingredients):", ingError);
          setDbStatus('offline');
        } else {
          setDbStatus('connected');
        }

        if (ingredientsData && ingredientsData.length > 0) {
          const purchaseSpecRow = settingsData?.find((s: any) => s.setting_key === 'ingredient_purchase_specs');
          let localPurchaseSpecs: Record<string, any> = {};
          try {
            const rawSpecs = localStorage.getItem('cafe-ingredient-purchase-specs');
            if (rawSpecs) localPurchaseSpecs = JSON.parse(rawSpecs) || {};
          } catch {}
          const cloudPurchaseSpecs =
            purchaseSpecRow?.setting_value && typeof purchaseSpecRow.setting_value === 'object'
              ? purchaseSpecRow.setting_value
              : {};
          const mergedPurchaseSpecs: Record<string, any> = { ...localPurchaseSpecs, ...cloudPurchaseSpecs };

          setIngredients(ingredientsData.map(ing => {
            const spec = mergedPurchaseSpecs[ing.id] || {};
            return {
              id: ing.id,
              name: ing.name,
              brand: ing.brand,
              sizePerUnit: ing.size_per_unit,
              pack_qty_1: ing.pack_qty_1,
              pack_unit_1: ing.pack_unit_1,
              pack_qty_2: ing.pack_qty_2,
              pack_unit_2: ing.pack_unit_2,
              purchase_mode: ing.purchase_mode ?? spec.purchase_mode,
              purchase_unit: ing.purchase_unit ?? spec.purchase_unit,
              bulk_pack_qty: ing.bulk_pack_qty ?? spec.bulk_pack_qty,
              total_pack_qty: ing.total_pack_qty ?? spec.total_pack_qty,
              total_pack_unit: ing.total_pack_unit ?? spec.total_pack_unit,
              min_stock_unit: ing.min_stock_unit ?? spec.min_stock_unit,
              min_order_unit: ing.min_order_unit ?? spec.min_order_unit,
              minStock: ing.min_stock,
              minOrder: ing.min_order,
              supplier: ing.supplier,
              unit: ing.unit,
              category: ing.category,
              image: ing.image,
              department: ing.department,
              branch: ing.branch ?? branch,
              is_active: ing.is_active,
              inactive_reason: ing.inactive_reason ?? undefined,
              inactive_at: ing.inactive_at ?? undefined,
            };
          }));
          reconcileObsoleteMapFromDb(ingredientsData, branch);
        } else {
          const savedIng = localStorage.getItem(`cafe-ingredients-v4-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-ingredients-v4') : null);
          const parsedIng = savedIng ? JSON.parse(savedIng) : INITIAL_INGREDIENTS;
          setIngredients(parsedIng);
          
        }

        if (stockData && stockData.length > 0) {
          const newStockRecord: StockRecord = {};
          stockData.forEach(record => {
            if (!newStockRecord[record.record_date]) newStockRecord[record.record_date] = {};
            newStockRecord[record.record_date][record.ingredient_id] = {
              in: record.stock_in ?? undefined,
              out: record.stock_out ?? undefined,
              remaining: record.remaining ?? undefined
            };
          });
          setStockRecord(newStockRecord);
        } else {
          const savedStock = localStorage.getItem(`cafe-stock-record-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-stock-record') : null);
          if (savedStock) {
            const parsedStock = JSON.parse(savedStock);
            setStockRecord(parsedStock);
            const stockInserts = [];
            for (const dateKey in parsedStock) {
              for (const ingId in parsedStock[dateKey]) {
                const val = parsedStock[dateKey][ingId];
                if (typeof val === 'number') {
                  stockInserts.push({ branch: user?.branch || 'Rayong', record_date: dateKey, ingredient_id: ingId, remaining: val });
                } else if (val) {
                  stockInserts.push({ branch: user?.branch || 'Rayong', 
                    record_date: dateKey, 
                    ingredient_id: ingId, 
                    stock_in: val.in ?? null, 
                    stock_out: val.out ?? null, 
                    remaining: val.remaining ?? null 
                  });
                }
              }
            }
            
          }
        }

        if (receivingData && receivingData.length > 0) {
          const formatted = receivingData.map(r => ({
            id: r.id,
            date: r.receive_date,
            ingredientId: r.ingredient_id,
            supplier: r.supplier,
            quantity: r.quantity,
            expiryDate: r.expiry_date,
            userName: r.user_name || '-'
          }));
          setReceivingRecords(formatted);
          try { localStorage.setItem(`cafe-receiving-records-${branch}`, JSON.stringify(formatted)); } catch (e) {}
          if (user?.branch === 'Rayong' || !user?.branch) { try { localStorage.setItem('cafe-receiving-records', JSON.stringify(formatted)); } catch (e) { console.warn('localStorage error', e); } }
        } else {
          const savedRec = localStorage.getItem(`cafe-receiving-records-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-receiving-records') : null);
          if (savedRec) {
            const parsedRec = JSON.parse(savedRec);
            setReceivingRecords(parsedRec);
            if (parsedRec.length > 0) {
              // Try inserting with user_name column first
              const { error: insError } = await supabase.from('receiving_records').insert(parsedRec.map((r: any) => ({ branch: branch,
                id: r.id,
                receive_date: r.date,
                ingredient_id: r.ingredientId,
                supplier: r.supplier,
                quantity: r.quantity,
                expiry_date: r.expiryDate || null,
                user_name: r.userName || null
              })));
              
              if (insError) {
                console.warn("Bulk insert to receiving_records with user_name column failed, retrying without user_name...", insError);
                // Fallback: Retry inserting without user_name column if columns don't match
                await supabase.from('receiving_records').insert(parsedRec.map((r: any) => ({ branch: branch,
                  id: r.id,
                  receive_date: r.date,
                  ingredient_id: r.ingredientId,
                  supplier: r.supplier,
                  quantity: r.quantity,
                  expiry_date: r.expiryDate || null
                })));
              }
            }
          } else {
            setReceivingRecords([]);
          }
        }

        if (logsData && logsData.length > 0) {
          const formattedLogs = logsData.map(l => ({
            id: l.id,
            timestamp: l.timestamp,
            userEmail: l.user_email,
            userRole: l.user_role,
            action: l.action,
            details: l.details
          }));
          setLogs(formattedLogs);
          try { localStorage.setItem(`cafe-audit-logs-${branch}`, JSON.stringify(formattedLogs)); } catch (e) {}
          if (branch === 'Rayong') { try { localStorage.setItem('cafe-audit-logs', JSON.stringify(formattedLogs)); } catch (e) {} }
        } else {
          const savedLogs = localStorage.getItem(`cafe-audit-logs-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-audit-logs') : null);
          if (savedLogs) {
            const parsedLogs = JSON.parse(savedLogs);
            setLogs(parsedLogs);
          } else {
            setLogs([]);
          }
        }

        if (checklistData && checklistData.length > 0) {
          const formattedChecklists = checklistData.map(c => ({
            id: c.id,
            timestamp: c.timestamp,
            type: c.type,
            reportDate: c.report_date,
            reporterName: c.reporter_name,
            ...c.data
          }));
          setChecklistRecords(formattedChecklists);
          try { localStorage.setItem(`cafe-checklist-records-${branch}`, JSON.stringify(formattedChecklists)); } catch (e) {}
          if (branch === 'Rayong') { try { localStorage.setItem('cafe-checklist-records', JSON.stringify(formattedChecklists)); } catch (e) {} }
        } else {
          const savedChecklist = localStorage.getItem(`cafe-checklist-records-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-checklist-records') : null);
          if (savedChecklist) {
            const parsedChecklist = JSON.parse(savedChecklist);
            setChecklistRecords(parsedChecklist);
          } else {
            setChecklistRecords([]);
          }
        }
        
        if (wasteData && wasteData.length > 0) {
          const formattedWaste = wasteData.map(w => ({
            id: w.id,
            timestamp: w.timestamp,
            date: w.date,
            department: w.department,
            ingredientId: w.ingredient_id,
            ingredientName: w.ingredient_name,
            quantity: w.quantity,
            unit: w.unit,
            cause: w.cause,
            solution: w.solution,
            imageUrl: w.image_url,
            recorderName: w.recorder_name
          }));
          setWasteLogs(formattedWaste);
          try { localStorage.setItem(`cafe-waste-logs-${branch}`, JSON.stringify(formattedWaste)); } catch (e) {}
          if (branch === 'Rayong') { try { localStorage.setItem('cafe-waste-logs', JSON.stringify(formattedWaste)); } catch (e) {} }
        } else {
          const savedWasteLogs = localStorage.getItem(`cafe-waste-logs-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-waste-logs') : null);
          if (savedWasteLogs) {
            const parsedWaste = JSON.parse(savedWasteLogs);
            setWasteLogs(parsedWaste);
            if (parsedWaste.length > 0) {
              await supabase.from('waste_logs').insert(parsedWaste.map((w: any) => ({ branch: branch,
                id: w.id && isValidUUID(w.id) ? w.id : generateUUID(),
                timestamp: w.timestamp || new Date().toISOString(),
                date: w.date,
                department: w.department,
                ingredient_id: w.ingredientId,
                ingredient_name: w.ingredientName,
                quantity: w.quantity,
                unit: w.unit,
                cause: w.cause,
                solution: w.solution,
                image_url: w.imageUrl,
                recorder_name: w.recorderName
              })));
            }
          } else {
            setWasteLogs([]);
          }
        }

        if (rndData && rndData.length > 0) {
          const formattedRnD = rndData.map(r => ({
            id: r.id,
            timestamp: r.timestamp,
            date: r.date,
            menuNameTH: r.menu_name_th,
            menuNameEN: r.menu_name_en,
            productLooks: r.product_looks,
            component: r.component,
            taste: JSON.parse(r.taste || '[""]'),
            flavor: JSON.parse(r.flavor || '[""]'),
            tasteResult: JSON.parse(r.taste_result || '[""]'),
            improvements: JSON.parse(r.improvements || '[""]'),
            commenterName: r.commenter_name,
            imageUrl: r.image_url,
            imageUrls: r.image_urls ? JSON.parse(r.image_urls) : [],
            recorderName: r.recorder_name
          }));
          setRnDReports(formattedRnD);
          try { localStorage.setItem(`cafe-rnd-reports-${branch}`, JSON.stringify(formattedRnD)); } catch (e) {}
          if (branch === 'Rayong') { try { localStorage.setItem('cafe-rnd-reports', JSON.stringify(formattedRnD)); } catch (e) {} }
        } else {
          const savedRnD = localStorage.getItem(`cafe-rnd-reports-${branch}`) || (branch === 'Rayong' ? localStorage.getItem('cafe-rnd-reports') : null);
          if (savedRnD) {
            const parsedRnD = JSON.parse(savedRnD);
            setRnDReports(parsedRnD);
          } else {
            setRnDReports([]);
          }
        }

        if (bakeryPlanDataList && bakeryPlanDataList.length > 0) {
          const formattedHistory = bakeryPlanDataList.map((h: any) => ({
            weekKey: h.week_key,
            weekLabel: h.week_label,
            savedAt: h.saved_at,
            user: h.user_name,
            data: h.plan_data
          }));
          try { localStorage.setItem(`bakeryPlanHistory-${branch}`, JSON.stringify(formattedHistory)); localStorage.setItem('bakeryPlanHistory', JSON.stringify(formattedHistory)); } catch (e) { console.warn('localStorage error', e); }
          if (formattedHistory.length > 0) {
            try { localStorage.setItem('bakeryPlanData', JSON.stringify(formattedHistory[0].data)); } catch (e) { console.warn('localStorage error', e); } // Load latest as current
            try { localStorage.setItem('bakeryPlanLastSaved', JSON.stringify({ date: formattedHistory[0].savedAt, user: formattedHistory[0].user })); } catch (e) { console.warn('localStorage error', e); }
          }
        } else {
           const historyStr = branch === 'Rayong' ? localStorage.getItem('bakeryPlanHistory') : null;
           if (historyStr) {
             const parsedHistory = JSON.parse(historyStr);
             
           }
        }

        // Sync & Load app_settings (Bakery formulas, notify settings, & Role Templates)
        let hasLineSettings = false;
        let hasDiscordSettings = false;
        let hasTelegramSettings = false;
        const branchSettingsData = (settingsData || []).filter((s: any) => s.branch === branch || !s.branch);
        const branchRoleTplRow = (settingsData || []).find((s: any) => s.setting_key === 'role_permissions_templates' && s.branch === branch);
        const globalRoleTplRow = (settingsData || []).find((s: any) => s.setting_key === 'role_permissions_templates' && s.branch === 'GLOBAL');
        const effectiveRoleTpl = branchRoleTplRow?.setting_value || globalRoleTplRow?.setting_value;
        if (effectiveRoleTpl && typeof effectiveRoleTpl === 'object') {
          const normalizedTpl = normalizeRoleTemplatesMap(effectiveRoleTpl, true);
          setRoleTemplates(normalizedTpl);
          try {
            localStorage.setItem(`role_permissions_templates_${branch}`, JSON.stringify(normalizedTpl));
            localStorage.setItem('role_permissions_templates_GLOBAL', JSON.stringify(normalizedTpl));
            localStorage.setItem('role_permissions_templates', JSON.stringify(normalizedTpl));
          } catch (e) {}
        } else {
          setRoleTemplates(getCachedRoleTemplates(branch));
        }

        if (branchSettingsData.length > 0) {
          branchSettingsData.forEach((setting: any) => {
            if (setting.setting_key === 'bakery_mixing_settings') {
              try { localStorage.setItem('bakeryMixingSettings', JSON.stringify(setting.setting_value)); } catch (e) { console.warn('localStorage error', e); }
            } else if (setting.setting_key === 'bakery_cutting_settings') {
              try { localStorage.setItem('bakeryCuttingSettings', JSON.stringify(setting.setting_value)); } catch (e) { console.warn('localStorage error', e); }
            } else if (setting.setting_key === 'bakery_item_settings') {
              try { localStorage.setItem('bakeryItemSettings', JSON.stringify(setting.setting_value)); } catch (e) { console.warn('localStorage error', e); }
            } else if (setting.setting_key === 'line_notify_settings') {
              try { localStorage.setItem('lineNotifySettings', JSON.stringify(setting.setting_value)); } catch (e) { console.warn('localStorage error', e); }
              hasLineSettings = true;
            } else if (setting.setting_key === 'discord_notify_settings') {
              try { localStorage.setItem('discordNotifySettings', JSON.stringify(setting.setting_value)); } catch (e) { console.warn('localStorage error', e); }
              hasDiscordSettings = true;
            } else if (setting.setting_key === 'telegram_notify_settings') {
              try { localStorage.setItem(TELEGRAM_STORAGE_KEY, JSON.stringify(setting.setting_value)); } catch (e) { console.warn('localStorage error', e); }
              hasTelegramSettings = true;
            }
          });
        }
        const loadedCorrectionRequests = await fetchStockCorrectionRequests(branch);
        setStockCorrectionRequests(loadedCorrectionRequests);

        const savedMixing = localStorage.getItem('bakeryMixingSettings');
        const savedCutting = localStorage.getItem('bakeryCuttingSettings');
        const savedItem = localStorage.getItem('bakeryItemSettings');
        
        const settingsInserts = [];
        if (branchSettingsData.length > 0) {
          if (!hasLineSettings) {
             const savedLine = localStorage.getItem('lineNotifySettings');
             if (savedLine) {
               try { settingsInserts.push({ setting_key: 'line_notify_settings', setting_value: JSON.parse(savedLine) }); } catch(e) {}
             } else {
               try { localStorage.setItem('lineNotifySettings', JSON.stringify(DEFAULT_LINE_NOTIFY_SETTINGS)); } catch (e) { console.warn('localStorage error', e); }
               settingsInserts.push({ setting_key: 'line_notify_settings', setting_value: DEFAULT_LINE_NOTIFY_SETTINGS });
             }
          }
          if (!hasDiscordSettings) {
             const savedDiscord = localStorage.getItem('discordNotifySettings');
             if (savedDiscord) {
               try { settingsInserts.push({ setting_key: 'discord_notify_settings', setting_value: JSON.parse(savedDiscord) }); } catch(e) {}
             } else {
               try { localStorage.setItem('discordNotifySettings', JSON.stringify(DEFAULT_DISCORD_NOTIFY_SETTINGS)); } catch (e) { console.warn('localStorage error', e); }
               settingsInserts.push({ setting_key: 'discord_notify_settings', setting_value: DEFAULT_DISCORD_NOTIFY_SETTINGS });
             }
          }
          if (!hasTelegramSettings) {
             const savedTelegram = localStorage.getItem(TELEGRAM_STORAGE_KEY);
             if (savedTelegram) {
               try { settingsInserts.push({ setting_key: 'telegram_notify_settings', setting_value: JSON.parse(savedTelegram) }); } catch(e) {}
             } else {
               try { localStorage.setItem(TELEGRAM_STORAGE_KEY, JSON.stringify(DEFAULT_TELEGRAM_NOTIFY_SETTINGS)); } catch (e) { console.warn('localStorage error', e); }
               settingsInserts.push({ setting_key: 'telegram_notify_settings', setting_value: DEFAULT_TELEGRAM_NOTIFY_SETTINGS });
             }
          }
        } else {
          // Push local settings to Supabase if Supabase settings are empty
          if (savedMixing) {
            try { settingsInserts.push({ setting_key: 'bakery_mixing_settings', setting_value: JSON.parse(savedMixing) }); } catch(e) {}
          }
          if (savedCutting) {
            try { settingsInserts.push({ setting_key: 'bakery_cutting_settings', setting_value: JSON.parse(savedCutting) }); } catch(e) {}
          }
          if (savedItem) {
            try { settingsInserts.push({ setting_key: 'bakery_item_settings', setting_value: JSON.parse(savedItem) }); } catch(e) {}
          }
          
          const savedLine = localStorage.getItem('lineNotifySettings') || JSON.stringify(DEFAULT_LINE_NOTIFY_SETTINGS);
          try { localStorage.setItem('lineNotifySettings', savedLine); } catch (e) { console.warn('localStorage error', e); }
          try { settingsInserts.push({ setting_key: 'line_notify_settings', setting_value: JSON.parse(savedLine) }); } catch(e) {}

          const savedDiscord = localStorage.getItem('discordNotifySettings') || JSON.stringify(DEFAULT_DISCORD_NOTIFY_SETTINGS);
          try { localStorage.setItem('discordNotifySettings', savedDiscord); } catch (e) { console.warn('localStorage error', e); }
          try { settingsInserts.push({ setting_key: 'discord_notify_settings', setting_value: JSON.parse(savedDiscord) }); } catch(e) {}

          const savedTelegram = localStorage.getItem(TELEGRAM_STORAGE_KEY) || JSON.stringify(DEFAULT_TELEGRAM_NOTIFY_SETTINGS);
          try { localStorage.setItem(TELEGRAM_STORAGE_KEY, savedTelegram); } catch (e) { console.warn('localStorage error', e); }
          try { settingsInserts.push({ setting_key: 'telegram_notify_settings', setting_value: JSON.parse(savedTelegram) }); } catch(e) {}
        }
        
        if (settingsInserts.length > 0 && supabase) {
          await supabase
            .from('app_settings')
            .upsert(settingsInserts.map(s => ({ ...s, branch })), { onConflict: 'branch,setting_key' });
        }
      } catch (error) {
        console.warn('Error loading data:', error);
        setDbStatus('offline');
      } finally {
        currentLoadedBranchRef.current = branch;
        setIsLoading(false);
      }
    };

    loadData();
  }, [user?.branch]);

  // Automated Backup to Supabase
  useEffect(() => {
    if (!supabase) return;

    const runBackup = async () => {
      try {
        const backupPayload = {
          bakeryPlanData: localStorage.getItem('bakeryPlanData'),
          bakeryMixingSettings: localStorage.getItem('bakeryMixingSettings'),
          bakeryCuttingSettings: localStorage.getItem('bakeryCuttingSettings'),
          ingredients: localStorage.getItem('cafe-ingredients-v4'),
          stock: localStorage.getItem('cafe-stock-record'),
          users: localStorage.getItem('cafe-app-users'),
          receiving: localStorage.getItem('cafe-receiving-records'),
          checklists: localStorage.getItem('cafe-checklist-records'),
          rnd: localStorage.getItem('cafe-rnd-reports')
        };
        
        // Attempt to insert into app_backups table
        const { error } = await supabase.from('app_backups').insert({ branch: user?.branch || 'Rayong',
          id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
          created_at: new Date().toISOString(),
          data: backupPayload
        });
        
        if (error) {
          console.warn('Backup to app_backups failed (table might missing), falling back to audit_logs:', error.message);
          // Fallback to audit_logs if app_backups doesn't exist
          await supabase.from('audit_logs').insert({ branch: user?.branch || 'Rayong',
            id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
            timestamp: new Date().toISOString(),
            user_email: 'system@automation',
            user_role: 'System',
            action: 'System Backup',
            details: JSON.stringify(backupPayload)
          });
        } else {
          console.log('Automated local backup to app_backups successful.');
        }
      } catch (err) {
        console.warn('Automated Backup Exception:', err);
      }
    };

    // Initial backup after 1 minute
    const initialTimeout = setTimeout(runBackup, 60 * 1000);
    // Then every 60 minutes
    const interval = setInterval(runBackup, 60 * 60 * 1000);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
    };
  }, []);

  const addWasteLog = async (logOrLogs: Omit<WasteLogEntry, 'id' | 'timestamp'> | Omit<WasteLogEntry, 'id' | 'timestamp'>[]) => {
    const logs = Array.isArray(logOrLogs) ? logOrLogs : [logOrLogs];
    if (logs.length === 0) return;

    const newLogs: WasteLogEntry[] = logs.map(log => ({
      ...log,
      id: generateUUID(),
      timestamp: new Date().toISOString()
    }));
    
    setWasteLogs(prev => {
      const updated = [...newLogs, ...prev].slice(0, 500); // keep history
      const currentBranch = user?.branch || 'Rayong';
      try {
        localStorage.setItem(`cafe-waste-logs-${currentBranch}`, JSON.stringify(updated));
      } catch (e) {
        console.warn('localStorage error, trying without bulky images', e);
        try {
          const stripped = updated.map(l => ({ ...l, imageUrl: l.imageUrl && l.imageUrl.length > 50000 ? undefined : l.imageUrl }));
          localStorage.setItem(`cafe-waste-logs-${currentBranch}`, JSON.stringify(stripped));
        } catch (e2) {
          console.warn('localStorage full');
        }
      }
      if (currentBranch === 'Rayong') {
        try { localStorage.setItem('cafe-waste-logs', JSON.stringify(updated)); } catch (e) {}
      }
      return updated;
    });

    if (supabase) {
      const { error } = await supabase.from('waste_logs').insert(
        newLogs.map(newLog => ({
          branch: user?.branch || 'Rayong',
          id: newLog.id,
          timestamp: newLog.timestamp,
          date: newLog.date,
          department: newLog.department,
          ingredient_id: newLog.ingredientId,
          ingredient_name: newLog.ingredientName,
          quantity: newLog.quantity,
          unit: newLog.unit,
          cause: newLog.cause,
          solution: newLog.solution,
          image_url: newLog.imageUrl,
          recorder_name: newLog.recorderName
        }))
      );
      if (error) {
        console.error("Supabase waste_logs insert error:", error);
        throw new Error(error.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูลลงฐานข้อมูล Supabase');
      }
    }

    if (newLogs.length === 1) {
      addLog(`บันทึกของเสีย (${newLogs[0].department})`, `บันทึกของเสีย ${newLogs[0].ingredientName} จำนวน ${newLogs[0].quantity} ${newLogs[0].unit}`);
    } else {
      const summaryNames = newLogs.map(l => `${l.ingredientName} (${l.quantity} ${l.unit})`).join(', ');
      addLog(`บันทึกของเสีย (${newLogs[0].department})`, `บันทึกของเสีย ${newLogs.length} รายการ: ${summaryNames}`);
    }

    // LINE and Discord notifications
    for (const newLog of newLogs) {
      sendLineNotification(
        `\n🗑️ [รายงานของเสีย - ${newLog.department}]\n` +
        `👤 ผู้บันทึก: ${newLog.recorderName}\n` +
        `📦 วัตถุดิบ: ${newLog.ingredientName}\n` +
        `🔢 จำนวน: ${newLog.quantity} ${newLog.unit}\n` +
        `⚠️ สาเหตุ: ${newLog.cause}` +
        (newLog.solution ? `\n💡 แนวทางแก้ไข: ${newLog.solution}` : ''),
        'notifyOnWaste'
      );

      sendDiscordNotification(
        `🗑️ **[รายงานของเสีย - ${newLog.department}]**\n` +
        `👤 ผู้บันทึก: ${newLog.recorderName}\n` +
        `📦 วัตถุดิบ: ${newLog.ingredientName}\n` +
        `🔢 จำนวน: ${newLog.quantity} ${newLog.unit}\n` +
        `⚠️ สาเหตุ: ${newLog.cause}` +
        (newLog.solution ? `\n💡 แนวทางแก้ไข: ${newLog.solution}` : ''),
        newLog.department === 'Bakery' ? 'notifyOnBakeryWaste' : 'notifyOnBarWaste'
      );
    }
  };

  const updateWasteLog = async (id: string, updates: Partial<WasteLogEntry>) => {
    setWasteLogs(prev => {
      const updated = prev.map(log => log.id === id ? { ...log, ...updates } : log);
      const currentBranch = user?.branch || 'Rayong';
      try {
        localStorage.setItem(`cafe-waste-logs-${currentBranch}`, JSON.stringify(updated));
      } catch (e) {
        console.warn('localStorage error', e);
      }
      if (currentBranch === 'Rayong') {
        try { localStorage.setItem('cafe-waste-logs', JSON.stringify(updated)); } catch (e) {}
      }
      return updated;
    });

    if (supabase && isValidUUID(id)) {
      try {
        const updateData: any = {};
        if (updates.cause !== undefined) updateData.cause = updates.cause;
        if (updates.solution !== undefined) updateData.solution = updates.solution;
        
        if (Object.keys(updateData).length > 0) {
          const { error } = await supabase.from('waste_logs').update(updateData).eq('id', id).eq('branch', user?.branch || 'Rayong');
          if (error) console.error("Supabase update waste log error:", error);
        }
      } catch (err) {
        console.error("Failed to update waste log in Supabase:", err);
      }
    }
  };

  const addRnDReport = async (report: Omit<RnDReportEntry, 'id' | 'timestamp'>) => {
    const newReport: RnDReportEntry = {
      ...report,
      id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
      timestamp: new Date().toISOString()
    };
    
    setRnDReports(prev => {
      const updated = [newReport, ...prev].slice(0, 500);
      if (user?.branch) {
        try { try { localStorage.setItem(`cafe-rnd-reports-${user.branch}`, JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } } catch(e) { console.warn('localStorage full'); }
      }
      if (user?.branch === 'Rayong' || !user?.branch) { try { try { localStorage.setItem('cafe-rnd-reports', JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } } catch(e) { console.warn('localStorage full'); } }
      return updated;
    });

    if (supabase) {
      await supabase.from('rnd_reports').insert({ branch: user?.branch || 'Rayong',
        id: newReport.id,
        timestamp: newReport.timestamp,
        date: newReport.date,
        menu_name_th: newReport.menuNameTH,
        menu_name_en: newReport.menuNameEN,
        product_looks: newReport.productLooks,
        component: newReport.component,
        taste: JSON.stringify(newReport.taste),
        flavor: JSON.stringify(newReport.flavor),
        taste_result: JSON.stringify(newReport.tasteResult),
        improvements: JSON.stringify(newReport.improvements),
        commenter_name: newReport.commenterName,
        image_url: newReport.imageUrl,
        image_urls: JSON.stringify(newReport.imageUrls || []),
        recorder_name: newReport.recorderName
      });
    }

    addLog(`บันทึก R&D Report`, `เพิ่มเมนูใหม่: ${report.menuNameTH} / ${report.menuNameEN}`);

    // LINE Notification
    const resultString = Array.isArray(newReport.tasteResult) 
      ? newReport.tasteResult.join(', ') 
      : newReport.tasteResult;
    sendLineNotification(
      `\n🧪 [พัฒนาเมนูใหม่ R&D - ${newReport.menuNameTH}]\n` +
      `👤 ผู้บันทึก: ${newReport.recorderName}\n` +
      `🏷️ เมนูหลัก: ${newReport.menuNameTH} (${newReport.menuNameEN})\n` +
      `📝 ส่วนผสม: ${newReport.component || '-'}\n` +
      `👅 ผลประเมินรสชาติ: ${resultString || '-'}`,
      'notifyOnRnD'
    );

    // Discord Notification
    sendDiscordNotification(
      `🧪 **[พัฒนาเมนูใหม่ R&D - ${newReport.menuNameTH}]**\n` +
      `👤 ผู้บันทึก: ${newReport.recorderName}\n` +
      `🏷️ เมนูหลัก: ${newReport.menuNameTH} (${newReport.menuNameEN})\n` +
      `📝 ส่วนผสม: ${newReport.component || '-'}\n` +
      `👅 ผลประเมินรสชาติ: ${resultString || '-'}`,
      'notifyOnRnD'
    );
  };

  const updateRnDReport = async (id: string, updatedData: Omit<RnDReportEntry, 'id' | 'timestamp'>) => {
    setRnDReports(prev => {
      const updated = prev.map(report => report.id === id ? { ...report, ...updatedData } : report);
      if (user?.branch) {
        try { try { localStorage.setItem(`cafe-rnd-reports-${user.branch}`, JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } } catch(e) { console.warn('localStorage full'); }
      }
      if (user?.branch === 'Rayong' || !user?.branch) { try { try { localStorage.setItem('cafe-rnd-reports', JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } } catch(e) { console.warn('localStorage full'); } }
      return updated;
    });

    if (supabase) {
      await supabase.from('rnd_reports').update({
        date: updatedData.date,
        menu_name_th: updatedData.menuNameTH,
        menu_name_en: updatedData.menuNameEN,
        product_looks: updatedData.productLooks,
        component: updatedData.component,
        taste: JSON.stringify(updatedData.taste),
        flavor: JSON.stringify(updatedData.flavor),
        taste_result: JSON.stringify(updatedData.tasteResult),
        improvements: JSON.stringify(updatedData.improvements),
        commenter_name: updatedData.commenterName,
        image_url: updatedData.imageUrl,
        image_urls: JSON.stringify(updatedData.imageUrls || []),
        recorder_name: updatedData.recorderName
      }).eq('id', id).eq('branch', user?.branch || 'Rayong');
    }

    addLog(`แก้ไข R&D Report`, `อัปเดตเมนู: ${updatedData.menuNameTH} / ${updatedData.menuNameEN}`);

    // LINE Notification
    const resultString = Array.isArray(updatedData.tasteResult) 
      ? updatedData.tasteResult.join(', ') 
      : updatedData.tasteResult;
    sendLineNotification(
      `\n📝 [อัปเดตสูตร R&D - ${updatedData.menuNameTH}]\n` +
      `👤 ผู้ปรับปรุง: ${updatedData.recorderName}\n` +
      `🏷️ เมนูหลัก: ${updatedData.menuNameTH} (${updatedData.menuNameEN})\n` +
      `👅 ผลประเมินล่าสุด: ${resultString || '-'}`,
      'notifyOnRnD'
    );

    // Discord Notification
    sendDiscordNotification(
      `📝 **[อัปเดตสูตร R&D - ${updatedData.menuNameTH}]**\n` +
      `👤 ผู้ปรับปรุง: ${updatedData.recorderName}\n` +
      `🏷️ เมนูหลัก: ${updatedData.menuNameTH} (${updatedData.menuNameEN})\n` +
      `👅 ผลประเมินล่าสุด: ${resultString || '-'}`,
      'notifyOnRnD'
    );
  };

  const resetData = () => {
    if (confirm('This will reset all ingredients to the default list. Your stock counts will be preserved where possible. Continue?')) {
      setIngredients(INITIAL_INGREDIENTS);
      if (supabase) {
        // Optional: Reset Supabase ingredients as well
      }
    }
  };

  const addLog = async (action: string, details: string) => {
    if (!user) return;
    const newLog: LogEntry = {
      id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
      timestamp: new Date().toISOString(),
      userEmail: user.name,
      userRole: user.role,
      action,
      details
    };
    setLogs(prev => {
      const updated = [newLog, ...prev].slice(0, 120);
      if (user?.branch) {
        try { localStorage.setItem(`cafe-audit-logs-${user.branch}`, JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); }
      }
      if (user?.branch === 'Rayong' || !user?.branch) { try { localStorage.setItem('cafe-audit-logs', JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } }
      return updated;
    });
    
    if (supabase) {
      await supabase.from('audit_logs').insert({ branch: user?.branch || 'Rayong',
        id: newLog.id,
        timestamp: newLog.timestamp,
        user_email: newLog.userEmail,
        user_role: newLog.userRole,
        action: newLog.action,
        details: newLog.details
      });
    }
  };

  const handleAddReceivingRecord = async (record: Omit<ReceivingRecord, 'id'>) => {
    const newRecord = { ...record, id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)), userName: user?.name || '-' };
    setReceivingRecords(prev => {
      const updated = [...prev, newRecord];
      if (user?.branch) {
        try { localStorage.setItem(`cafe-receiving-records-${user.branch}`, JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); }
      }
      if (user?.branch === 'Rayong' || !user?.branch) { try { localStorage.setItem('cafe-receiving-records', JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } }
      return updated;
    });
    
    if (supabase) {
      const { error } = await supabase.from('receiving_records').insert({ branch: user?.branch || 'Rayong',
        id: newRecord.id,
        receive_date: newRecord.date,
        ingredient_id: newRecord.ingredientId,
        supplier: newRecord.supplier,
        quantity: newRecord.quantity,
        expiry_date: newRecord.expiryDate || null,
        user_name: newRecord.userName
      });

      if (error) {
        console.warn("Inserting receiving record with user_name column failed, retrying without user_name...", error);
        // Fallback: Retry inserting without user_name column
        const { error: retryError } = await supabase.from('receiving_records').insert({ branch: user?.branch || 'Rayong',
          id: newRecord.id,
          receive_date: newRecord.date,
          ingredient_id: newRecord.ingredientId,
          supplier: newRecord.supplier,
          quantity: newRecord.quantity,
          expiry_date: newRecord.expiryDate || null
        });
        if (retryError) {
          console.warn("Inserting receiving record completely failed:", retryError);
        }
      }
    }
    
    const ingredient = ingredients.find(i => i.id === record.ingredientId);
    addLog('บันทึกการรับวัตถุดิบ', `รับ ${ingredient?.name || 'ไม่ทราบชื่อ'} จำนวน ${record.quantity} ${ingredient?.unit || ''} (วันที่ ${record.date})`);

    // Update stock record "in" field (Condition 2: if daily count was submitted first, add incoming qty to existing counted remaining)
    setStockRecord(prev => {
      const dateKey = record.date;
      const dayRecord = prev[dateKey] || {};
      const currentVal = dayRecord[record.ingredientId];
      
      let currentObj = { in: undefined as number | undefined, out: undefined as number | undefined, remaining: undefined as number | undefined };
      if (typeof currentVal === 'number') {
        currentObj = { in: undefined, out: undefined, remaining: currentVal };
      } else if (currentVal) {
        currentObj = {
          in: currentVal.in ?? undefined,
          out: currentVal.out ?? undefined,
          remaining: currentVal.remaining ?? undefined,
        };
      }

      currentObj.in = roundStockQty((currentObj.in ?? 0) + record.quantity);
      if (currentObj.remaining !== undefined && currentObj.remaining !== null) {
        currentObj.remaining = roundStockQty(currentObj.remaining + record.quantity);
      }

      const nextRecord: StockRecord = {
        ...prev,
        [dateKey]: {
          ...dayRecord,
          [record.ingredientId]: currentObj
        }
      };
      const computedOut = computeStockTableMatrix([{ id: record.ingredientId }], nextRecord, [dateKey])[dateKey]?.[record.ingredientId]?.out;
      currentObj.out = computedOut;

      if (supabase) {
        supabase.from('stock_records').upsert({ branch: user?.branch || 'Rayong',
          record_date: dateKey,
          ingredient_id: record.ingredientId,
          stock_in: currentObj.in,
          stock_out: computedOut ?? null,
          remaining: currentObj.remaining ?? null
        }, { onConflict: 'record_date,ingredient_id,branch' }).then();
      }

      return nextRecord;
    });

    alert('บันทึกการรับวัตถุดิบเรียบร้อยแล้ว ข้อมูลถูกอัปเดตในตารางหลัก');
    setActiveTab('home');

    // LINE Notification
    const ingName = ingredient?.name || 'ไม่ทราบชื่อ';
    sendLineNotification(
      `\n📥 [รับวัตถุดิบนำเข้า - ${ingredient?.department || 'บาร์'}]\n` +
      `👤 ผู้รับ: ${newRecord.userName}\n` +
      `📦 วัตถุดิบ: ${ingName}\n` +
      `🔢 จำนวน: ${record.quantity} ${ingredient?.unit || ''}\n` +
      `🏢 ผู้จัดจำหน่าย: ${record.supplier || '-'}` +
      (record.expiryDate ? `\n⏳ วันหมดอายุ: ${record.expiryDate}` : ''),
      'notifyOnReceiving'
    );

    // Discord Notification
    sendDiscordNotification(
      `📥 **[รับวัตถุดิบนำเข้า - ${ingredient?.department || 'บาร์'}]**\n` +
      `👤 ผู้รับ: ${newRecord.userName}\n` +
      `📦 วัตถุดิบ: ${ingName}\n` +
      `🔢 จำนวน: ${record.quantity} ${ingredient?.unit || ''}\n` +
      `🏢 ผู้จัดจำหน่าย: ${record.supplier || '-'}` +
      (record.expiryDate ? `\n⏳ วันหมดอายุ: ${record.expiryDate}` : ''),
      ingredient?.department === 'Bakery' ? 'notifyOnBakeryReceiving' : 'notifyOnBarReceiving'
    );
  };

  const handleDeleteReceivingRecord = async (id: string) => {
    const record = receivingRecords.find(r => r.id === id);
    const ingredient = ingredients.find(i => i.id === record?.ingredientId);
    if (!record) return;

    addLog('ลบรายการรับวัตถุดิบ', `ลบรายการรับ ${ingredient?.name || 'ไม่ทราบชื่อ'} จำนวน ${record?.quantity || 0} ${ingredient?.unit || ''} (วันที่ ${record?.date || '-'})`);
    setReceivingRecords(prev => {
      const updated = prev.filter(r => r.id !== id);
      if (user?.branch) {
        try { localStorage.setItem(`cafe-receiving-records-${user.branch}`, JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); }
      }
      if (user?.branch === 'Rayong' || !user?.branch) { try { localStorage.setItem('cafe-receiving-records', JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } }
      return updated;
    });
    
    // Reverse stock record "in" field
    setStockRecord(prev => {
      const dateKey = record.date;
      const dayRecord = prev[dateKey] || {};
      const currentVal = dayRecord[record.ingredientId];
      if (!currentVal) return prev;

      let currentObj = { in: undefined as number | undefined, out: undefined as number | undefined, remaining: undefined as number | undefined };
      if (typeof currentVal === 'number') {
        currentObj = { in: undefined, out: undefined, remaining: currentVal };
      } else if (currentVal) {
        currentObj = {
          in: currentVal.in ?? undefined,
          out: currentVal.out ?? undefined,
          remaining: currentVal.remaining ?? undefined,
        };
      }

      // Reverse the quantity
      if (currentObj.in !== undefined && currentObj.in !== null) {
        currentObj.in = roundStockQty(Math.max(0, currentObj.in - record.quantity));
        if (currentObj.in === 0) currentObj.in = undefined;
      }
      if (currentObj.remaining !== undefined && currentObj.remaining !== null) {
        currentObj.remaining = roundStockQty(Math.max(0, currentObj.remaining - record.quantity));
      }

      const isEmptyCell = currentObj.in === undefined && currentObj.remaining === undefined;
      if (isEmptyCell) {
        if (supabase) {
          supabase.from('stock_records').delete().match({ record_date: dateKey, ingredient_id: record.ingredientId, branch: user?.branch || 'Rayong' }).then();
        }
        const { [record.ingredientId]: _, ...rest } = dayRecord;
        if (Object.keys(rest).length === 0) {
          const { [dateKey]: __, ...restDays } = prev;
          return restDays;
        }
        return {
          ...prev,
          [dateKey]: rest
        };
      }

      const nextRecord: StockRecord = {
        ...prev,
        [dateKey]: {
          ...dayRecord,
          [record.ingredientId]: currentObj
        }
      };
      const computedOut = computeStockTableMatrix([{ id: record.ingredientId }], nextRecord, [dateKey])[dateKey]?.[record.ingredientId]?.out;
      currentObj.out = computedOut;

      if (supabase) {
        supabase.from('stock_records').upsert({ branch: user?.branch || 'Rayong',
          record_date: dateKey,
          ingredient_id: record.ingredientId,
          stock_in: currentObj.in ?? null,
          stock_out: computedOut ?? null,
          remaining: currentObj.remaining ?? null
        }, { onConflict: 'record_date,ingredient_id,branch' }).then();
      }

      return nextRecord;
    });

    if (supabase) {
      await supabase.from('receiving_records').delete().eq('id', id).eq('branch', user?.branch || 'Rayong');
    }
  };

  const handleAddIngredient = async (ingredient: Ingredient) => {
    const stockPermKey = ingredient.department === 'Bakery' ? 'kitchen_stock' : 'bar_stock';
    if (!canEditPage(user, stockPermKey, roleTemplates)) return;
    setIngredients(prev => [...prev, ingredient]);
    addLog('เพิ่มวัตถุดิบใหม่', `เพิ่ม ${ingredient.name} (${ingredient.category})`);
    setIsFormOpen(false);
    
    if (supabase) {
      const payload: Record<string, any> = {
        branch: user?.branch || 'Rayong',
        id: ingredient.id,
        name: ingredient.name,
        brand: ingredient.brand,
        size_per_unit: ingredient.sizePerUnit,
        min_stock: ingredient.minStock,
        min_order: ingredient.minOrder,
        supplier: ingredient.supplier,
        unit: ingredient.unit,
        category: ingredient.category,
        image: ingredient.image,
        department: ingredient.department
      };

      if (ingredient.pack_qty_1 !== undefined) payload.pack_qty_1 = ingredient.pack_qty_1;
      if (ingredient.pack_unit_1 !== undefined) payload.pack_unit_1 = ingredient.pack_unit_1;
      if (ingredient.pack_qty_2 !== undefined) payload.pack_qty_2 = ingredient.pack_qty_2;
      if (ingredient.pack_unit_2 !== undefined) payload.pack_unit_2 = ingredient.pack_unit_2;
      if (ingredient.purchase_mode !== undefined) payload.purchase_mode = ingredient.purchase_mode;
      if (ingredient.purchase_unit !== undefined) payload.purchase_unit = ingredient.purchase_unit;
      if (ingredient.bulk_pack_qty !== undefined) payload.bulk_pack_qty = ingredient.bulk_pack_qty;
      if (ingredient.total_pack_qty !== undefined) payload.total_pack_qty = ingredient.total_pack_qty;
      if (ingredient.total_pack_unit !== undefined) payload.total_pack_unit = ingredient.total_pack_unit;
      if (ingredient.min_stock_unit !== undefined) payload.min_stock_unit = ingredient.min_stock_unit;
      if (ingredient.min_order_unit !== undefined) payload.min_order_unit = ingredient.min_order_unit;

      const { error } = await supabase.from('ingredients').insert(payload);
      // Fallback: If columns do not exist yet in Supabase schema cache
      if (error && (error.code === 'PGRST204' || error.message?.includes('pack_') || error.message?.includes('purchase_') || error.message?.includes('total_pack_') || error.message?.includes('min_') || error.message?.includes('column'))) {
        delete payload.pack_qty_1;
        delete payload.pack_unit_1;
        delete payload.pack_qty_2;
        delete payload.pack_unit_2;
        delete payload.purchase_mode;
        delete payload.purchase_unit;
        delete payload.bulk_pack_qty;
        delete payload.total_pack_qty;
        delete payload.total_pack_unit;
        delete payload.min_stock_unit;
        delete payload.min_order_unit;
        await supabase.from('ingredients').insert(payload);
      }
    }
  };

  const handleEditIngredient = async (updatedIngredient: Ingredient) => {
    const stockPermKey = updatedIngredient.department === 'Bakery' ? 'kitchen_stock' : 'bar_stock';
    if (!canEditPage(user, stockPermKey, roleTemplates)) return;
    setIngredients(prev => prev.map(ing => ing.id === updatedIngredient.id ? updatedIngredient : ing));
    addLog('แก้ไขข้อมูลวัตถุดิบ', `แก้ไขข้อมูล ${updatedIngredient.name}`);
    setEditingIngredient(null);
    
    if (supabase) {
      const updatePayload: Record<string, any> = {
        name: updatedIngredient.name,
        brand: updatedIngredient.brand,
        size_per_unit: updatedIngredient.sizePerUnit,
        min_stock: updatedIngredient.minStock,
        min_order: updatedIngredient.minOrder,
        supplier: updatedIngredient.supplier,
        unit: updatedIngredient.unit,
        category: updatedIngredient.category,
        image: updatedIngredient.image,
        department: updatedIngredient.department
      };

      if (updatedIngredient.pack_qty_1 !== undefined) updatePayload.pack_qty_1 = updatedIngredient.pack_qty_1;
      if (updatedIngredient.pack_unit_1 !== undefined) updatePayload.pack_unit_1 = updatedIngredient.pack_unit_1;
      if (updatedIngredient.pack_qty_2 !== undefined) updatePayload.pack_qty_2 = updatedIngredient.pack_qty_2;
      if (updatedIngredient.pack_unit_2 !== undefined) updatePayload.pack_unit_2 = updatedIngredient.pack_unit_2;
      if (updatedIngredient.purchase_mode !== undefined) updatePayload.purchase_mode = updatedIngredient.purchase_mode;
      if (updatedIngredient.purchase_unit !== undefined) updatePayload.purchase_unit = updatedIngredient.purchase_unit;
      if (updatedIngredient.bulk_pack_qty !== undefined) updatePayload.bulk_pack_qty = updatedIngredient.bulk_pack_qty;
      if (updatedIngredient.total_pack_qty !== undefined) updatePayload.total_pack_qty = updatedIngredient.total_pack_qty;
      if (updatedIngredient.total_pack_unit !== undefined) updatePayload.total_pack_unit = updatedIngredient.total_pack_unit;
      if (updatedIngredient.min_stock_unit !== undefined) updatePayload.min_stock_unit = updatedIngredient.min_stock_unit;
      if (updatedIngredient.min_order_unit !== undefined) updatePayload.min_order_unit = updatedIngredient.min_order_unit;

      const { error } = await supabase.from('ingredients').update(updatePayload).eq('id', updatedIngredient.id).eq('branch', user?.branch || 'Rayong');
      // Fallback: If columns do not exist yet in Supabase schema cache
      if (error && (error.code === 'PGRST204' || error.message?.includes('pack_') || error.message?.includes('purchase_') || error.message?.includes('total_pack_') || error.message?.includes('min_') || error.message?.includes('column'))) {
        delete updatePayload.pack_qty_1;
        delete updatePayload.pack_unit_1;
        delete updatePayload.pack_qty_2;
        delete updatePayload.pack_unit_2;
        delete updatePayload.purchase_mode;
        delete updatePayload.purchase_unit;
        delete updatePayload.bulk_pack_qty;
        delete updatePayload.total_pack_qty;
        delete updatePayload.total_pack_unit;
        delete updatePayload.min_stock_unit;
        delete updatePayload.min_order_unit;
        await supabase.from('ingredients').update(updatePayload).eq('id', updatedIngredient.id).eq('branch', user?.branch || 'Rayong');
      }
    }
  };

  const handleDeleteIngredient = async (id: string) => {
    const ingredient = ingredients.find(i => i.id === id);
    const stockPermKey = ingredient?.department === 'Bakery' ? 'kitchen_stock' : 'bar_stock';
    if (!canEditPage(user, stockPermKey, roleTemplates)) return;
    addLog('ลบวัตถุดิบ', `ลบ ${ingredient?.name || 'ไม่ทราบชื่อ'}`);
    setIngredients(prev => prev.filter(i => i.id !== id));
    
    if (supabase) {
      await supabase.from('ingredients').delete().eq('id', id).eq('branch', user?.branch || 'Rayong');
    }
  };

  const [isExportDropdownOpen, setIsExportDropdownOpen] = useState(false);
  const stockExportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (isExportDropdownOpen) {
        setIsExportDropdownOpen(false);
      }
    };
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, [isExportDropdownOpen]);

  const handleImportExcel = () => {
    fileInputRef.current?.click();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[firstSheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet);

      if (!jsonData || jsonData.length === 0) {
        alert('ไม่พบข้อมูลในไฟล์ Excel (หรืออาจจะเป็นไฟล์เปล่า)');
        e.target.value = '';
        return;
      }

      // 1. Identify which mode of import we should run by inspecting the keys of the first row.
      const firstRowKeys = Object.keys(jsonData[0] || {});
      const hasStockColumns = firstRowKeys.some(key => {
        const lowerKey = key.toLowerCase();
        const hasIn = lowerKey.includes('เข้า') || lowerKey.includes('in');
        const hasOut = lowerKey.includes('เบิก') || lowerKey.includes('out');
        const hasRemaining = (lowerKey.includes('คงเหลือ') || lowerKey.includes('เหลือ') || lowerKey.includes('remain')) && !lowerKey.includes('ขั้นต่ำ') && !lowerKey.includes('min');
        return hasIn || hasOut || hasRemaining;
      });

      const mapColumn = (row: any, thNames: string[], enNames: string[]) => {
        const keys = Object.keys(row);
        for (const key of keys) {
           const cleanKey = key.trim().toLowerCase();
           if (thNames.some(th => th.trim().toLowerCase() === cleanKey) || enNames.some(en => en.trim().toLowerCase() === cleanKey)) {
             return String(row[key]);
           }
        }
        return '';
      };

      if (hasStockColumns) {
        // --- MODE A: STOCK RECORD COUNT IMPORT ---
        let parsedRecordsCount = 0;
        const skippedNewIngredients: string[] = [];
        const daysCount = Math.max(1, Math.min(7, differenceInDays(dateRange.end, dateRange.start) + 1));
        const weekDays = Array.from({ length: daysCount }).map((_, i) => addDays(dateRange.start, i));
        
        const updatedStockRecords = { ...stockRecord };
        const upsertsToDb: any[] = [];

        for (let i = 0; i < jsonData.length; i++) {
          const row: any = jsonData[i];
          const name = mapColumn(row, ['รายการสินค้า', 'ชื่อสินค้า', 'ชื่อรายการสินค้า', 'วัตถุดิบ'], ['name', 'Item Name']);
          if (!name) continue;

          // Find matching ingredient in state
          const matchedIngredient = ingredients.find(ing => 
            ing.name.trim().toLowerCase() === name.trim().toLowerCase()
          );

          if (!matchedIngredient) continue;

          const rowKeys = Object.keys(row);

          weekDays.forEach(day => {
            const dateKey = format(day, 'yyyy-MM-dd');
            const dayFormatted_dM = format(day, 'd/M');       // e.g. "27/7"
            const dayFormatted_ddMM = format(day, 'dd/MM');   // e.g. "27/07"
            const dayAbbrevEng = format(day, 'EEE').toUpperCase(); // e.g. "MON"

            let inValue: number | undefined = undefined;
            let remainingValue: number | undefined = undefined;

            rowKeys.forEach(key => {
              const cleanKey = key.trim().toUpperCase();
              
              // Column headers are usually: "MON 27/7 เข้า", "27/7 คงเหลือ", etc. (ยอดเบิกคำนวณจากสูตรอัตโนมัติ)
              const matchesDate = cleanKey.includes(dayFormatted_dM) || cleanKey.includes(dayFormatted_ddMM);
              const matchesDayName = cleanKey.includes(dayAbbrevEng);

              if (matchesDate || (firstRowKeys.length < 15 && matchesDayName)) {
                const valStr = String(row[key]).trim();
                const numVal = parseFloat(valStr);

                if (!isNaN(numVal)) {
                  if (cleanKey.includes('เข้า') || cleanKey.includes('IN')) {
                    inValue = numVal;
                  } else if (cleanKey.includes('คงเหลือ') || cleanKey.includes('เหลือ') || cleanKey.includes('REMAINING') || cleanKey.includes('REMAIN')) {
                    remainingValue = numVal;
                  }
                }
              }
            });

            if (inValue !== undefined || remainingValue !== undefined) {
              if (!updatedStockRecords[dateKey]) {
                updatedStockRecords[dateKey] = {};
              }

              const existingVal = updatedStockRecords[dateKey][matchedIngredient.id];
              const currentObj =
                typeof existingVal === 'number'
                  ? { remaining: existingVal as number | undefined }
                  : { ...(existingVal || {}) };
              
              if (inValue !== undefined) currentObj.in = inValue;
              if (remainingValue !== undefined) currentObj.remaining = remainingValue;

              updatedStockRecords[dateKey][matchedIngredient.id] = currentObj;
              parsedRecordsCount++;

              upsertsToDb.push({
                branch: user?.branch || 'Rayong',
                record_date: dateKey,
                ingredient_id: matchedIngredient.id,
                stock_in: currentObj.in ?? null,
                stock_out: null,
                remaining: currentObj.remaining ?? null
              });
            }
          });
        }

        if (parsedRecordsCount > 0) {
          setStockImportPreviewData({ updatedStockRecords, parsedRecordsCount, upsertsToDb, skippedNewIngredients });
        } else {
          alert('ไม่พบข้อมูลยอดสต็อกของวันที่ตรงกับสัปดาห์นี้ในไฟล์ กรุณาตรวจสอบวันที่และชื่อรายการสินค้าในตาราง Excel ของท่าน');
        }

      } else {
        // --- MODE B: INGREDIENTS MASTER LIST IMPORT ---
        let newIngredients: Ingredient[] = [];

        for (let i = 0; i < jsonData.length; i++) {
          const row: any = jsonData[i];
          
          const name = mapColumn(row, ['ชื่อสินค้า', 'ชื่อรายการสินค้า', 'รายการสินค้า', 'วัตถุดิบ'], ['name', 'Item Name']);
          if (!name) continue; // ข้ามถ้าไม่มีชื่อสินค้า

          const brand = mapColumn(row, ['ยี่ห้อ'], ['brand', 'Brand']);
          const sizePerUnit = mapColumn(row, ['ขนาด/หน่วย', 'ขนาดบรรจุ'], ['sizePerUnit', 'Size/Unit', 'size']);
          
          const minStockStr = mapColumn(row, ['คงเหลือขั้นต่ำ', 'จำนวนคงเหลือขั้นต่ำ'], ['minStock', 'Min Stock']);
          const minStock = parseFloat(minStockStr) || 0;
          
          const minOrderStr = mapColumn(row, ['สั่งซื้อขั้นต่ำ', 'จำนวนสั่งซื้อขั้นต่ำ'], ['minOrder', 'Min Order']);
          const minOrder = parseFloat(minOrderStr) || 0;
          
          const supplier = mapColumn(row, ['ผู้จัดจำหน่าย', 'ชื่อผู้จัดจำหน่าย'], ['supplier', 'Supplier']);
          const unit = mapColumn(row, ['หน่วย', 'หน่วยนับ'], ['unit', 'Unit']) || 'ชิ้น';
          const category = mapColumn(row, ['หมวดหมู่'], ['category', 'Category']) || 'อื่นๆ';
          const image = mapColumn(row, ['รูปภาพ', 'ลิงก์รูปภาพ'], ['image', 'Image', 'Image URL']);
          
          const departmentStr = mapColumn(row, ['แผนก'], ['department', 'Department']);
          let department: 'Bar' | 'Bakery' | 'Kitchen' = 'Bar';
          if (departmentStr.toLowerCase().includes('bakery') || departmentStr.includes('ครัว') || departmentStr.includes('เบเกอรี่')) {
            department = 'Bakery';
          } else if (departmentStr.toLowerCase().includes('kitchen') || departmentStr.includes('อาหาร')) {
            department = 'Kitchen';
          }

          const newId = `ing_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

          newIngredients.push({
            id: newId,
            name,
            brand,
            sizePerUnit,
            minStock,
            minOrder,
            supplier,
            unit,
            category,
            image,
            department,
          });
        }

        if (newIngredients.length > 0) {
          setImportPreviewData(newIngredients);
        } else {
          alert('ไม่พบข้อมูลวัตถุดิบที่ถูกต้องในไฟล์ หรือไม่มีคอลัมน์ "ชื่อสินค้า"');
        }
      }

    } catch (error) {
      console.error('Error parsing excel:', error);
      alert('เกิดข้อผิดพลาดในการอ่านไฟล์ กรุณาตรวจสอบว่าไฟล์ถูกต้องและไม่ได้ถูกเข้ารหัส');
    }

    // Reset input value so upload can be triggered again with the same file
    e.target.value = '';
  };

  
  const handleConfirmStockImport = async () => {
    if (!stockImportPreviewData) return;
    await stockImportSave.runSave(async () => {
      const { updatedStockRecords, parsedRecordsCount, upsertsToDb, skippedNewIngredients } = stockImportPreviewData;

      setStockRecord(updatedStockRecords);
      setIsStockDirty(true);
      addLog('นำเข้ายอดสต็อกรายสัปดาห์', `นำเข้าข้อมูลยอดสต็อก ${parsedRecordsCount} รายการจากไฟล์ Excel`);
      if (supabase && upsertsToDb.length > 0) {
        const { error } = await supabase.from('stock_records').upsert(upsertsToDb, {
          onConflict: 'record_date,ingredient_id,branch'
        });
        if (error) {
          console.error('Supabase stock upsert error:', error);
          alert(`นำเข้าสำเร็จบนหน้าจอชั่วคราว แต่บันทึกลงฐานข้อมูลล้มเหลว: ${error.message}`);
        } else {
          alert(`นำเข้ายอดสต็อกสำเร็จจำนวน ${parsedRecordsCount} รายการ และบันทึกลงฐานข้อมูลแล้ว` + (skippedNewIngredients.length > 0 ? `\n\nคำเตือน: ข้ามรายการ ${skippedNewIngredients.length} รายการ (${skippedNewIngredients.slice(0, 3).join(', ')}${skippedNewIngredients.length > 3 ? '...' : ''}) เนื่องจากยังไม่มีรายชื่อในระบบ กรุณาใช้ปุ่ม "โหลดเทมเพลต" เพื่อเพิ่มวัตถุดิบใหม่ก่อน` : ''));
        }
      } else {
        alert(`นำเข้ายอดสต็อกสำเร็จจำนวน ${parsedRecordsCount} รายการ (บันทึกในเครื่องชั่วคราว)` + (skippedNewIngredients.length > 0 ? `\n\nคำเตือน: ข้ามรายการ ${skippedNewIngredients.length} รายการเนื่องจากไม่มีในระบบ กรุณาเพิ่มวัตถุดิบในระบบก่อน` : ''));
      }
      setStockImportPreviewData(null);
    });
  };

  const handleDeletePreviewItem = (indexToDelete: number) => {
    if (importPreviewData) {
      setImportPreviewData(importPreviewData.filter((_, idx) => idx !== indexToDelete));
      if (editingPreviewIngredientIdx === indexToDelete) {
        setEditingPreviewIngredientIdx(null);
      } else if (editingPreviewIngredientIdx !== null && editingPreviewIngredientIdx > indexToDelete) {
        setEditingPreviewIngredientIdx(editingPreviewIngredientIdx - 1);
      }
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreviewData) return;
    await ingredientImportSave.runSave(async () => {
      const newIngredients = importPreviewData;
      
      // Calculate days for the current week's date range to initialize default stock counts to 0
      const daysCount = Math.max(1, Math.min(7, differenceInDays(dateRange.end, dateRange.start) + 1));
      const weekDays = Array.from({ length: daysCount }).map((_, i) => addDays(dateRange.start, i));
      
      const updatedStockRecords = { ...stockRecord };
      const defaultStockDb: any[] = [];
      newIngredients.forEach(ing => {
        weekDays.forEach(day => {
          const dateKey = format(day, 'yyyy-MM-dd');
          if (!updatedStockRecords[dateKey]) {
            updatedStockRecords[dateKey] = {};
          }
          updatedStockRecords[dateKey][ing.id] = { in: 0, out: 0, remaining: 0 };
          
          defaultStockDb.push({
            branch: user?.branch || 'Rayong',
            record_date: dateKey,
            ingredient_id: ing.id,
            stock_in: 0,
            stock_out: 0,
            remaining: 0
          });
        });
      });

      // Insert into state and db
      setIngredients(prev => [...prev, ...newIngredients]);
      addLog('นำเข้าข้อมูลวัตถุดิบ', `นำเข้าข้อมูลจำนวน ${newIngredients.length} รายการ`);
      
      if (supabase) {
        const insertData = newIngredients.map(ing => ({
          branch: user?.branch || 'Rayong',
          id: ing.id,
          name: ing.name,
          brand: ing.brand,
          size_per_unit: ing.sizePerUnit,
          min_stock: ing.minStock,
          min_order: ing.minOrder,
          supplier: ing.supplier,
          unit: ing.unit,
          category: ing.category,
          image: ing.image,
          department: ing.department
        }));
        
        const { error } = await supabase.from('ingredients').insert(insertData);
        if (error) {
          console.error('Error saving imported ingredients:', error);
          setImportError('เกิดข้อผิดพลาดในการบันทึกข้อมูลลงฐานข้อมูล');
        } else {
          if (defaultStockDb.length > 0) {
            const { error: stockError } = await supabase
              .from('stock_records')
              .upsert(defaultStockDb, { onConflict: 'record_date,ingredient_id,branch' });
            if (stockError) {
              console.error('Error saving default stock records:', stockError);
            }
          }
          setImportPreviewData(null);
          alert(`นำเข้าข้อมูลวัตถุดิบสำเร็จ ${newIngredients.length} รายการ (เริ่มตั้งค่าสต็อกเริ่มต้นเป็น 0 ทุกวันในสัปดาห์นี้)`);
        }
      } else {
        setImportPreviewData(null);
      }
    });
  };

  const handleUpdateStock = async (ingredientId: string, date: Date, field: 'in' | 'out' | 'remaining', value: number | undefined) => {
    // ยอดเบิก (out) ไม่อนุญาตให้คีย์เอง ต้องคำนวณจากสูตรเท่านั้น
    if (field === 'out') return;
    const stockPermKey = activeTab === 'bakeryStock' ? 'kitchen_stock' : 'bar_stock';
    if (!canEditPage(user, stockPermKey, roleTemplates)) return;
    setIsStockDirty(true);
    const dateKey = format(date, 'yyyy-MM-dd');
    const ingredient = ingredients.find(i => i.id === ingredientId);
    const fieldLabel = field === 'in' ? 'เข้า' : 'คงเหลือ';
    addLog('แก้ไขสต็อกรายช่อง', `แก้ไข ${ingredient?.name || 'ไม่ทราบชื่อ'} ช่อง ${fieldLabel} เป็น ${value ?? 'ว่าง'} (วันที่ ${dateKey})`);
    
    // Save current state to history before updating
    setHistory(prev => [...prev, stockRecord].slice(-20));
    setFuture([]); // Clear future on new action

    setStockRecord(prev => {
      const dayRecord = prev[dateKey] || {};
      const currentVal = dayRecord[ingredientId];
      
      let currentObj = { in: undefined as number | undefined, out: undefined as number | undefined, remaining: undefined as number | undefined };
      if (typeof currentVal === 'number') {
        currentObj = { in: undefined, out: undefined, remaining: currentVal };
      } else if (currentVal) {
        currentObj = {
          in: currentVal.in ?? undefined,
          out: currentVal.out ?? undefined,
          remaining: currentVal.remaining ?? undefined,
        };
      }

      currentObj[field] = value;

      if (currentObj.in === undefined && currentObj.remaining === undefined) {
        if (supabase) {
          supabase.from('stock_records').delete().match({ record_date: dateKey, ingredient_id: ingredientId, branch: user?.branch || 'Rayong' }).then();
        }
        const { [ingredientId]: _, ...rest } = dayRecord;
        if (Object.keys(rest).length === 0) {
          const { [dateKey]: __, ...restDays } = prev;
          return restDays;
        }
        return { ...prev, [dateKey]: rest };
      }

      const nextRecord: StockRecord = {
        ...prev,
        [dateKey]: {
          ...dayRecord,
          [ingredientId]: currentObj
        }
      };
      const computedOut = computeStockTableMatrix([{ id: ingredientId }], nextRecord, [dateKey])[dateKey]?.[ingredientId]?.out;
      currentObj.out = computedOut;

      if (supabase) {
        supabase.from('stock_records').upsert({ branch: user?.branch || 'Rayong',
          record_date: dateKey,
          ingredient_id: ingredientId,
          stock_in: currentObj.in ?? null,
          stock_out: computedOut ?? null,
          remaining: currentObj.remaining ?? null
        }, { onConflict: 'record_date,ingredient_id,branch' }).then();
      }

      return nextRecord;
    });
  };

  const handleClearDay = async (dateKey: string) => {
    const stockPermKey = activeTab === 'bakeryStock' ? 'kitchen_stock' : 'bar_stock';
    if (!canEditPage(user, stockPermKey, roleTemplates)) return;
    setIsStockDirty(true);
    const dept = activeTab === 'barStock' ? 'Bar' : 'Bakery';
    const deptIngredients = ingredients.filter(item => normalizeStockDepartment(item.department) === dept);
    const targetIds = deptIngredients.map(ing => ing.id);

    addLog('ล้างข้อมูลรายวัน', `ล้างข้อมูลสต็อกทั้งหมดของวันที่ ${dateKey} (${dept})`);

    setHistory(prev => [...prev, stockRecord].slice(-20));
    setFuture([]);

    setStockRecord(prev => {
      const newRecord = { ...prev };
      if (newRecord[dateKey]) {
        const dayRecord = { ...newRecord[dateKey] };
        targetIds.forEach(id => {
          delete dayRecord[id];
        });
        if (Object.keys(dayRecord).length === 0) {
          delete newRecord[dateKey];
        } else {
          newRecord[dateKey] = dayRecord;
        }
      }
      return newRecord;
    });
    
    if (supabase) {
      await supabase.from('stock_records').delete().eq('record_date', dateKey).in('ingredient_id', targetIds).eq('branch', user?.branch || 'Rayong');
    }
  };

  const handleClearIngredientWeek = async (ingredientId: string) => {
    const stockPermKey = activeTab === 'bakeryStock' ? 'kitchen_stock' : 'bar_stock';
    if (!canEditPage(user, stockPermKey, roleTemplates)) return;
    setIsStockDirty(true);
    const daysCount = Math.max(1, Math.min(7, differenceInDays(dateRange.end, dateRange.start) + 1));
    const weekDays = Array.from({ length: daysCount }).map((_, i) => format(addDays(dateRange.start, i), 'yyyy-MM-dd'));
    const ingredient = ingredients.find(i => i.id === ingredientId);

    addLog('ล้างข้อมูลวัตถุดิบรายสัปดาห์', `ล้างข้อมูล ${ingredient?.name || 'ไม่ทราบชื่อ'} ทั้งสัปดาห์`);

    setHistory(prev => [...prev, stockRecord].slice(-20));
    setFuture([]);

    setStockRecord(prev => {
      const newRecord = { ...prev };
      weekDays.forEach(dateKey => {
        if (newRecord[dateKey] && newRecord[dateKey][ingredientId]) {
          const dayRecord = { ...newRecord[dateKey] };
          delete dayRecord[ingredientId];
          if (Object.keys(dayRecord).length === 0) {
            delete newRecord[dateKey];
          } else {
            newRecord[dateKey] = dayRecord;
          }
        }
      });
      return newRecord;
    });
    
    if (supabase) {
      await supabase.from('stock_records').delete().eq('ingredient_id', ingredientId).in('record_date', weekDays).eq('branch', user?.branch || 'Rayong');
    }
  };

  const handleSubmitDailyCount = async (dateKey: string, counts: Record<string, number>, department?: string) => {
    const changes: Array<{ ingredientId: string, ingredientName: string, oldVal: number | string, newVal: number, unit: string }> = [];
    
    Object.entries(counts).forEach(([ingredientId, count]) => {
      const currentVal = stockRecord[dateKey]?.[ingredientId];
      let currentRemaining: number | string = '-';
      if (typeof currentVal === 'number') {
        currentRemaining = currentVal;
      } else if (currentVal && typeof currentVal.remaining === 'number') {
        currentRemaining = currentVal.remaining;
      }
      
      if (currentRemaining !== count) {
        const ingredient = ingredients.find(ing => ing.id === ingredientId);
        if (ingredient) {
          changes.push({
            ingredientId,
            ingredientName: ingredient.name,
            oldVal: currentRemaining,
            newVal: count,
            unit: ingredient.unit
          });
        }
      }
    });

    const detailsStr = JSON.stringify({
      date: dateKey,
      department: department || 'Bar',
      summary: `ส่งรายงานตรวจนับประจำวันที่ ${dateKey} (เปลี่ยนแปลง ${changes.length} รายการ)`,
      changes: changes
    });

    addLog(`ส่งรายงานตรวจนับสต็อก${department ? ` (${department})` : ''}`, detailsStr);
    setHistory(prev => [...prev, stockRecord].slice(-20));
    setFuture([]);

    // Condition 3 & Condition 2 base: Daily Stock Count explicitly sets remaining to the counted quantity
    const nextStockRecord: StockRecord = { ...stockRecord };
    const nextDayRecord = { ...(nextStockRecord[dateKey] || {}) };
    Object.entries(counts).forEach(([ingredientId, count]) => {
      const currentVal = nextDayRecord[ingredientId];
      let currentObj: { in?: number; out?: number; remaining?: number } = {};
      if (typeof currentVal === 'number') {
        currentObj = { remaining: currentVal };
      } else if (currentVal) {
        currentObj = {
          in: currentVal.in ?? undefined,
          out: currentVal.out ?? undefined,
          remaining: currentVal.remaining ?? undefined,
        };
      }
      currentObj.remaining = count;
      nextDayRecord[ingredientId] = currentObj;
    });
    nextStockRecord[dateKey] = nextDayRecord;

    const computedMatrix = computeStockTableMatrix(
      Object.keys(counts).map(id => ({ id })),
      nextStockRecord,
      [dateKey]
    );
    Object.keys(counts).forEach(ingredientId => {
      const entry = nextDayRecord[ingredientId];
      if (entry && typeof entry === 'object') {
        entry.out = computedMatrix[dateKey]?.[ingredientId]?.out ?? 0;
      }
    });

    setStockRecord(nextStockRecord);
    
    if (supabase) {
      const upserts = Object.entries(counts).map(([ingredientId, count]) => {
        const entry = nextDayRecord[ingredientId];
        const currentIn = typeof entry !== 'number' && entry ? (entry.in ?? null) : null;
        const computedOut = computedMatrix[dateKey]?.[ingredientId]?.out ?? 0;
        return {
          branch: user?.branch || 'Rayong',
          record_date: dateKey,
          ingredient_id: ingredientId,
          stock_in: currentIn,
          stock_out: computedOut,
          remaining: count
        };
      });
      
      if (upserts.length > 0) {
        const { error } = await supabase.from('stock_records').upsert(
          upserts, 
          { onConflict: 'record_date,ingredient_id,branch' }
        );
        if (error) {
          console.warn("Upsert error:", error);
          setAppToast({ type: 'error', message: `เกิดข้อผิดพลาดในการบันทึก: ${error.message}` });
          return;
        }
      }
    }
    
    setAppToast({ type: 'success', message: `ส่งรายงานตรวจนับประจำวันที่ ${dateKey} เรียบร้อยแล้ว ข้อมูลถูกอัปเดตในตารางหลัก` });
    setActiveTab('home');

    // LINE Notification
    let notificationMsg = `\n📦 [รายงานตรวจนับสต็อก - สรุปประจำวัน ${department || ''}]\n` +
                          `👤 ผู้บันทึก: ${user?.name || 'Unknown'}\n` +
                          `📅 วันที่บันทึกสต็อก: ${dateKey}\n` +
                          `📝 การเปลี่ยนแปลง: ${changes.length} รายการ\n`;
    
    let discordMsg = `📦 **[รายงานตรวจนับสต็อก - สรุปประจำวัน ${department || ''}]**\n` +
                     `👤 ผู้บันทึก: ${user?.name || 'Unknown'}\n` +
                     `📅 วันที่บันทึกสต็อก: ${dateKey}\n` +
                     `📝 การเปลี่ยนแปลง: ${changes.length} รายการ\n`;

    if (changes.length > 0) {
      notificationMsg += `\n🔍 รายการหลักที่เปลี่ยนแปลง:\n`;
      discordMsg += `\n🔍 รายการหลักที่เปลี่ยนแปลง:\n`;
      changes.slice(0, 10).forEach((item) => {
        notificationMsg += `- ${item.ingredientName}: ${item.oldVal === '-' ? '-' : `${item.oldVal} `}➔ ${item.newVal} ${item.unit}\n`;
        discordMsg += `- ${item.ingredientName}: ${item.oldVal === '-' ? '-' : `${item.oldVal} `}➔ ${item.newVal} ${item.unit}\n`;
      });
      if (changes.length > 10) {
        notificationMsg += `...และอีก ${changes.length - 10} รายการ`;
        discordMsg += `...และอีก ${changes.length - 10} รายการ`;
      }
    } else {
      notificationMsg += `ไม่มีรายการใดเปลี่ยนแปลง (ยอดคงเหลือตรงกับระบบ)`;
      discordMsg += `ไม่มีรายการใดเปลี่ยนแปลง (ยอดคงเหลือตรงกับระบบ)`;
    }

    sendLineNotification(notificationMsg, 'notifyOnStockSubmit');
    sendDiscordNotification(
      discordMsg,
      department === 'Bakery' ? 'notifyOnBakeryDailyCount' : 'notifyOnBarDailyCount'
    );
  };

  // Helper: Apply direct remaining overrides on a date, recompute stock_out, and sync Supabase
  const applyRemainingUpdatesForDate = async (
    dateKey: string,
    updates: Array<{ ingredientId: string; remaining: number | null }>
  ): Promise<boolean> => {
    const branch = user?.branch || 'Rayong';
    const nextStockRecord: StockRecord = { ...stockRecord };
    const nextDayRecord = { ...(nextStockRecord[dateKey] || {}) };
    const toDeleteIds: string[] = [];
    const toUpsertIds: string[] = [];

    updates.forEach(({ ingredientId, remaining }) => {
      const currentVal = nextDayRecord[ingredientId];
      let currentObj: { in?: number; out?: number; remaining?: number } = {};
      if (typeof currentVal === 'number') {
        currentObj = { remaining: currentVal };
      } else if (currentVal) {
        currentObj = {
          in: currentVal.in ?? undefined,
          out: currentVal.out ?? undefined,
          remaining: currentVal.remaining ?? undefined,
        };
      }

      if (remaining === null) {
        if (currentObj.in === undefined) {
          delete nextDayRecord[ingredientId];
          toDeleteIds.push(ingredientId);
        } else {
          delete currentObj.remaining;
          nextDayRecord[ingredientId] = currentObj;
          toUpsertIds.push(ingredientId);
        }
      } else {
        currentObj.remaining = remaining;
        nextDayRecord[ingredientId] = currentObj;
        toUpsertIds.push(ingredientId);
      }
    });

    if (Object.keys(nextDayRecord).length === 0) {
      delete nextStockRecord[dateKey];
    } else {
      nextStockRecord[dateKey] = nextDayRecord;
    }

    const computedMatrix = computeStockTableMatrix(
      updates.map((u) => ({ id: u.ingredientId })),
      nextStockRecord,
      [dateKey]
    );

    toUpsertIds.forEach((id) => {
      const entry = nextDayRecord[id];
      if (entry && typeof entry === 'object') {
        entry.out = computedMatrix[dateKey]?.[id]?.out ?? 0;
      }
    });

    setHistory((prev) => [...prev, stockRecord].slice(-20));
    setFuture([]);
    setStockRecord(nextStockRecord);

    if (supabase) {
      if (toDeleteIds.length > 0) {
        const { error: delErr } = await supabase
          .from('stock_records')
          .delete()
          .eq('record_date', dateKey)
          .eq('branch', branch)
          .in('ingredient_id', toDeleteIds);
        if (delErr) {
          setAppToast({ type: 'error', message: `กู้คืน/ลบข้อมูลไม่สำเร็จ: ${delErr.message}` });
          return false;
        }
      }

      if (toUpsertIds.length > 0) {
        const upserts = toUpsertIds.map((id) => {
          const entry = nextDayRecord[id];
          const currentIn = entry && typeof entry === 'object' ? entry.in ?? null : null;
          const currentRem =
            typeof entry === 'number' ? entry : entry && typeof entry === 'object' ? entry.remaining ?? null : null;
          const computedOut = computedMatrix[dateKey]?.[id]?.out ?? 0;
          return {
            branch,
            record_date: dateKey,
            ingredient_id: id,
            stock_in: currentIn,
            stock_out: computedOut,
            remaining: currentRem,
          };
        });
        const { error: upErr } = await supabase
          .from('stock_records')
          .upsert(upserts, { onConflict: 'record_date,ingredient_id,branch' });
        if (upErr) {
          setAppToast({ type: 'error', message: `อัปเดตยอดสต็อกไม่สำเร็จ: ${upErr.message}` });
          return false;
        }
      }
    }
    return true;
  };

  const handleRollbackStockSubmit = async ({
    dateKey,
    department,
    changes,
    reason,
  }: {
    log: LogEntry;
    dateKey: string;
    department: 'Bar' | 'Bakery';
    changes: StockSubmitChangeItem[];
    reason: string;
  }): Promise<boolean> => {
    const overrides = changes.map((ch) => ({
      ingredientId: ch.ingredientId,
      remaining:
        ch.oldVal === '-' || ch.oldVal === '' || ch.oldVal === null || ch.oldVal === undefined
          ? null
          : Number(ch.oldVal),
    }));

    const ok = await applyRemainingUpdatesForDate(dateKey, overrides);
    if (!ok) return false;

    const rollbackChanges = changes.map((ch) => ({
      ingredientId: ch.ingredientId,
      ingredientName: ch.ingredientName,
      oldVal: ch.newVal,
      newVal: ch.oldVal,
      unit: ch.unit,
    }));

    await addLog(
      `กู้คืนยอดตรวจนับสต็อก (${department})`,
      JSON.stringify({
        date: dateKey,
        department,
        summary: `กู้คืนยอดตรวจนับวันที่ ${dateKey} กลับค่าเดิม (${changes.length} รายการ) — เหตุผล: ${reason}`,
        changes: rollbackChanges,
      })
    );

    const preview = changes
      .slice(0, 6)
      .map((c) => `- ${c.ingredientName}: ${c.newVal} ➔ ${c.oldVal === '-' ? 'ลบค่า(-)' : c.oldVal} ${c.unit}`)
      .join('\n');
    const more = changes.length > 6 ? `\n...และอีก ${changes.length - 6} รายการ` : '';
    const msg =
      `⏪ **[กู้คืนยอดตรวจนับสต็อก (${department})]**\n` +
      `👤 ผู้ดำเนินการ: ${user?.name || 'Admin'}\n` +
      `📅 วันที่สต็อก: ${dateKey}\n` +
      `📝 เหตุผล: ${reason}\n` +
      `🔄 รายการ (${changes.length}):\n${preview}${more}`;

    sendDiscordNotification(
      msg,
      department === 'Bakery' ? 'notifyOnBakeryDailyCount' : 'notifyOnBarDailyCount'
    );
    setAppToast({ type: 'success', message: `กู้คืนยอดสต็อกวันที่ ${dateKey} เรียบร้อยแล้ว` });
    return true;
  };

  const handleQuickEditStockSubmit = async ({
    dateKey,
    department,
    updates,
    reason,
  }: {
    logId?: string;
    dateKey: string;
    department: 'Bar' | 'Bakery';
    updates: Array<{
      ingredientId: string;
      ingredientName: string;
      unit: string;
      oldVal: number | string;
      newVal: number;
    }>;
    reason: string;
  }): Promise<boolean> => {
    const ok = await applyRemainingUpdatesForDate(
      dateKey,
      updates.map((u) => ({ ingredientId: u.ingredientId, remaining: u.newVal }))
    );
    if (!ok) return false;

    await addLog(
      `แก้ยอดตรวจนับสต็อก (${department})`,
      JSON.stringify({
        date: dateKey,
        department,
        summary: `Admin แก้ยอดตรวจนับวันที่ ${dateKey} (${updates.length} รายการ) — เหตุผล: ${reason}`,
        changes: updates,
      })
    );

    const preview = updates
      .slice(0, 8)
      .map((u) => `- ${u.ingredientName}: ${u.oldVal} ➔ ${u.newVal} ${u.unit}`)
      .join('\n');
    const msg =
      `✏️ **[Admin แก้ยอดตรวจนับสต็อก (${department})]**\n` +
      `👤 ผู้แก้ไข: ${user?.name || 'Admin'}\n` +
      `📅 วันที่สต็อก: ${dateKey}\n` +
      `📝 เหตุผล: ${reason}\n` +
      `🔍 รายการที่แก้ (${updates.length}):\n${preview}`;

    sendDiscordNotification(
      msg,
      department === 'Bakery' ? 'notifyOnBakeryDailyCount' : 'notifyOnBarDailyCount'
    );
    setAppToast({ type: 'success', message: `แก้ไขยอดสต็อกวันที่ ${dateKey} เรียบร้อยแล้ว` });
    return true;
  };

  const handleCreateStockCorrectionRequest = async ({
    department,
    targetDate,
    reason,
    items,
    sourceLogId,
  }: {
    department: 'Bar' | 'Bakery';
    targetDate: string;
    reason: string;
    items: StockCorrectionItem[];
    sourceLogId?: string;
  }): Promise<boolean> => {
    const branch = user?.branch || 'Rayong';
    const newReq: StockCorrectionRequest = {
      id: generateUUID(),
      branch,
      department,
      targetDate,
      requestedBy: user?.name || 'Staff',
      requestedByRole: user?.role || 'USER',
      requestedAt: new Date().toISOString(),
      reason,
      items,
      status: 'pending',
      sourceLogId,
    };
    const nextList = [newReq, ...stockCorrectionRequests];
    setStockCorrectionRequests(nextList);
    const res = await saveStockCorrectionRequests(branch, nextList);
    if (!res.ok) {
      setAppToast({ type: 'error', message: `บันทึกคำขอไม่สำเร็จ: ${res.error || ''}` });
      return false;
    }

    await addLog(
      `ขอแก้ไขยอดสต็อก (${department})`,
      JSON.stringify({
        date: targetDate,
        department,
        summary: `ส่งคำขอแก้ยอดสต็อกวันที่ ${targetDate} (${items.length} รายการ) — ${reason}`,
        changes: items.map((it) => ({
          ingredientId: it.ingredientId,
          ingredientName: it.ingredientName,
          oldVal: it.currentVal ?? '-',
          newVal: it.requestedVal,
          unit: it.unit,
        })),
      })
    );

    const preview = items
      .slice(0, 6)
      .map((it) => `- ${it.ingredientName}: ${it.currentVal ?? '-'} ➔ ${it.requestedVal} ${it.unit}`)
      .join('\n');
    const msg =
      `📝 **[คำขอแก้ไขยอดสต็อก (${department}) - รออนุมัติ]**\n` +
      `👤 ผู้ขอแก้ไข: ${newReq.requestedBy}\n` +
      `📅 วันที่สต็อก: ${targetDate}\n` +
      `💬 เหตุผล: ${reason}\n` +
      `📦 รายการ (${items.length}):\n${preview}`;

    sendDiscordNotification(
      msg,
      department === 'Bakery' ? 'notifyOnBakeryDailyCount' : 'notifyOnBarDailyCount'
    );
    setAppToast({ type: 'success', message: `ส่งคำขอแก้ยอดสต็อกวันที่ ${targetDate} เพื่อรออนุมัติแล้ว` });
    return true;
  };

  const handleApproveStockCorrectionRequest = async (
    requestId: string,
    reviewNote?: string
  ): Promise<boolean> => {
    const branch = user?.branch || 'Rayong';
    const target = stockCorrectionRequests.find((r) => r.id === requestId);
    if (!target || target.status !== 'pending') return false;

    const ok = await applyRemainingUpdatesForDate(
      target.targetDate,
      target.items.map((it) => ({ ingredientId: it.ingredientId, remaining: it.requestedVal }))
    );
    if (!ok) return false;

    const nowIso = new Date().toISOString();
    const reviewer = user?.name || 'Admin';
    const nextList = stockCorrectionRequests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            status: 'approved' as const,
            reviewedBy: reviewer,
            reviewedAt: nowIso,
            reviewNote,
          }
        : r
    );
    setStockCorrectionRequests(nextList);
    await saveStockCorrectionRequests(branch, nextList);

    await addLog(
      `แก้ยอดตรวจนับสต็อก (${target.department})`,
      JSON.stringify({
        date: target.targetDate,
        department: target.department,
        summary: `อนุมัติคำขอแก้ยอดของ ${target.requestedBy} (วันที่ ${target.targetDate}, ${target.items.length} รายการ)${reviewNote ? ` — ${reviewNote}` : ''}`,
        changes: target.items.map((it) => ({
          ingredientId: it.ingredientId,
          ingredientName: it.ingredientName,
          oldVal: it.currentVal ?? '-',
          newVal: it.requestedVal,
          unit: it.unit,
        })),
      })
    );

    const preview = target.items
      .slice(0, 6)
      .map((it) => `- ${it.ingredientName}: ${it.currentVal ?? '-'} ➔ ${it.requestedVal} ${it.unit}`)
      .join('\n');
    const msg =
      `✅ **[อนุมัติแก้ไขยอดสต็อก (${target.department})]**\n` +
      `👤 ผู้ขอ: ${target.requestedBy} | ผู้อนุมัติ: ${reviewer}\n` +
      `📅 วันที่สต็อก: ${target.targetDate}\n` +
      `📝 เหตุผลคำขอ: ${target.reason}\n` +
      (reviewNote ? `💬 หมายเหตุผู้อนุมัติ: ${reviewNote}\n` : '') +
      `📦 ยอดที่อัปเดตแล้ว:\n${preview}`;

    sendDiscordNotification(
      msg,
      target.department === 'Bakery' ? 'notifyOnBakeryDailyCount' : 'notifyOnBarDailyCount'
    );
    setAppToast({ type: 'success', message: `อนุมัติแก้ยอดสต็อกวันที่ ${target.targetDate} เรียบร้อยแล้ว` });
    return true;
  };

  const handleRejectStockCorrectionRequest = async (
    requestId: string,
    reviewNote: string
  ): Promise<boolean> => {
    const branch = user?.branch || 'Rayong';
    const target = stockCorrectionRequests.find((r) => r.id === requestId);
    if (!target || target.status !== 'pending') return false;

    const nowIso = new Date().toISOString();
    const reviewer = user?.name || 'Admin';
    const nextList = stockCorrectionRequests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            status: 'rejected' as const,
            reviewedBy: reviewer,
            reviewedAt: nowIso,
            reviewNote,
          }
        : r
    );
    setStockCorrectionRequests(nextList);
    await saveStockCorrectionRequests(branch, nextList);

    await addLog(
      `ปฏิเสธคำขอแก้ยอดสต็อก (${target.department})`,
      `ปฏิเสธคำขอแก้ยอดของ ${target.requestedBy} (วันที่ ${target.targetDate}) — เหตุผล: ${reviewNote}`
    );

    const msg =
      `❌ **[ปฏิเสธคำขอแก้ไขยอดสต็อก (${target.department})]**\n` +
      `👤 ผู้ขอ: ${target.requestedBy} | ผู้พิจารณา: ${reviewer}\n` +
      `📅 วันที่สต็อก: ${target.targetDate}\n` +
      `💬 เหตุผลที่ปฏิเสธ: ${reviewNote}`;

    sendDiscordNotification(
      msg,
      target.department === 'Bakery' ? 'notifyOnBakeryDailyCount' : 'notifyOnBarDailyCount'
    );
    setAppToast({ type: 'success', message: `ปฏิเสธคำขอแก้ยอดของ ${target.requestedBy} แล้ว` });
    return true;
  };

  const handleSaveChecklist = async (type: 'Check-in' | 'Check-out', data: any) => {
    const newRecord = { ...data, type, userEmail: user?.name, id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)) };
    setChecklistRecords(prev => {
      const updated = [newRecord, ...prev].slice(0, 120);
      if (user?.branch) {
        try { localStorage.setItem(`cafe-checklist-records-${user.branch}`, JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); }
      }
      if (user?.branch === 'Rayong' || !user?.branch) { try { localStorage.setItem('cafe-checklist-records', JSON.stringify(updated)); } catch (e) { console.warn('localStorage error', e); } }
      return updated;
    });
    addLog(`${type} สำหรับบาร์`, `บันทึกรายการตรวจสอบ ${type} เรียบร้อยแล้ว เมื่อ ${format(new Date(), 'HH:mm')}`);
    
    if (supabase) {
      const { timestamp, type: recordType, reportDate, reporterName, id, userEmail, ...recordData } = newRecord;
      await supabase.from('checklist_records').insert({ branch: user?.branch || 'Rayong',
        id,
        timestamp,
        type: recordType,
        report_date: reportDate,
        reporter_name: reporterName,
        data: recordData
      });
    }
    
    alert(`บันทึก ${type} เรียบร้อยแล้ว`);
    setActiveTab('home');

    // LINE Notification
    const dept = (data.coffeeWeights || data.coffeeDialIn) ? 'บาร์ (Bar)' : 'เบเกอรี่ (Bakery)';
    sendLineNotification(
      `\n📋 [รายงานเช็คลิสต์ - ${dept}]\n` +
      `👤 ผู้บันทึก: ${data.reporterName || '-'}\n` +
      `📅 วันที่รายงาน: ${data.reportDate}\n` +
      `⚙️ ประเภทงาน: ${type}`,
      'notifyOnChecklist'
    );

    // Discord Notification
    const isBarChecklist = Boolean(data.coffeeWeights || data.coffeeDialIn);
    sendDiscordNotification(
      `📋 **[รายงานเช็คลิสต์ - ${dept}]**\n` +
      `👤 ผู้บันทึก: ${data.reporterName || '-'}\n` +
      `📅 วันที่รายงาน: ${data.reportDate}\n` +
      `⚙️ ประเภทงาน: ${type}`,
      isBarChecklist ? 'notifyOnBarChecklist' : 'notifyOnBakeryChecklist'
    );

    if (isBarChecklist && data.coffeeWeights) {
      const coffeeEntries = Object.entries(data.coffeeWeights as Record<string, any>).filter(
        ([, val]) => Number(val) > 0
      );
      if (coffeeEntries.length > 0) {
        const coffeeSummary = coffeeEntries
          .map(([id, val]) => {
            const ing = ingredients.find(i => i.id === id);
            return `- ${ing?.name || id}: ${val} g`;
          })
          .join('\n');
        sendDiscordNotification(
          `☕ **[รายงานเมล็ดกาแฟ & Waste ประจำวัน]**\n` +
          `👤 ผู้บันทึก: ${data.reporterName || '-'}\n` +
          `📅 วันที่: ${data.reportDate} (${type})\n` +
          coffeeSummary,
          'notifyOnCoffeeWaste'
        );
      }
    }
  };

  const syncStockRecordToSupabase = async (newStockRecord: StockRecord) => {
    if (!supabase) return;
    
    const computedMatrix = computeStockTableMatrix(ingredients, newStockRecord);
    const stockInserts: any[] = [];
    for (const dateKey in newStockRecord) {
      for (const ingId in newStockRecord[dateKey]) {
        const val = newStockRecord[dateKey][ingId];
        const computedOut = computedMatrix[dateKey]?.[ingId]?.out;
        if (typeof val === 'number') {
          stockInserts.push({
            branch: user?.branch || 'Rayong',
            record_date: dateKey,
            ingredient_id: ingId,
            stock_out: computedOut ?? null,
            remaining: val
          });
        } else if (val) {
          stockInserts.push({
            branch: user?.branch || 'Rayong', 
            record_date: dateKey, 
            ingredient_id: ingId, 
            stock_in: val.in ?? null, 
            stock_out: computedOut ?? val.out ?? null, 
            remaining: val.remaining ?? null 
          });
        }
      }
    }
    
    // Delete all existing records and insert new ones
    await supabase.from('stock_records').delete().eq('branch', user?.branch || 'Rayong');
    if (stockInserts.length > 0) {
      await supabase.from('stock_records').insert(stockInserts);
    }
  };

  const handleUndo = async () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    const newHistory = history.slice(0, -1);

    setFuture(prev => [stockRecord, ...prev].slice(0, 20));
    setHistory(newHistory);
    setStockRecord(previous);
    setIsStockDirty(true);
    
    await syncStockRecordToSupabase(previous);
  };

  const handleRedo = async () => {
    if (future.length === 0) return;
    const next = future[0];
    const newFuture = future.slice(1);

    setHistory(prev => [...prev, stockRecord].slice(-20));
    setFuture(newFuture);
    setStockRecord(next);
    setIsStockDirty(true);
    
    await syncStockRecordToSupabase(next);
  };

  const handleSaveStock = async () => {
    setIsSavingStock(true);
    const branch = user?.branch || 'Rayong';
    const dept = activeTab === 'barStock' ? 'Bar' : 'Bakery';
    const recorderName = user?.name || user?.email || 'User';

    try {
      // 1. Save to local storage
      localStorage.setItem(`cafe-stock-record-${branch}`, JSON.stringify(stockRecord));
      if (branch === 'Rayong') {
        localStorage.setItem('cafe-stock-record', JSON.stringify(stockRecord));
      }

      // 2. Save to Supabase
      if (supabase && dbStatus !== 'offline') {
        await syncStockRecordToSupabase(stockRecord);

        // Audit log in Supabase
        try {
          await supabase.from('audit_logs').insert({
            id: generateUUID(),
            branch,
            timestamp: new Date().toISOString(),
            user_email: recorderName,
            user_role: user?.role || 'Staff',
            action: 'บันทึกข้อมูลสต็อก',
            details: `บันทึกข้อมูลสรุปสต็อก (${dept === 'Bar' ? 'บาร์' : 'ครัว'}) สำเร็จ`,
          });
        } catch (logErr) {
          console.warn('Supabase audit log error:', logErr);
        }
      }

      addLog('บันทึกข้อมูลสต็อก', `บันทึกข้อมูลสต็อก (${dept === 'Bar' ? 'บาร์' : 'ครัว'}) สำเร็จ`);
      sendDiscordNotification(
        `📦 **[บันทึกตารางสรุปสต็อก - ${dept === 'Bar' ? 'บาร์ (Bar)' : 'ครัว (Bakery)'} · สาขา ${branch}]**\n` +
        `👤 ผู้บันทึก: ${recorderName}\n` +
        `🕒 เวลา: ${format(new Date(), 'dd/MM/yyyy HH:mm')}`,
        dept === 'Bakery' ? 'notifyOnBakeryStock' : 'notifyOnBarStock'
      );
      setIsStockDirty(false);
      setJustSavedStock(true);
      setTimeout(() => {
        setJustSavedStock(false);
      }, 2500);
    } catch (err: any) {
      console.error('Save stock error:', err);
    } finally {
      setIsSavingStock(false);
    }
  };



  const exportExcel = async () => {
    
    const daysCount = Math.max(1, Math.min(7, differenceInDays(dateRange.end, dateRange.start) + 1));
    const weekDays = Array.from({ length: daysCount }).map((_, i) => addDays(dateRange.start, i));
    
    const dept = activeTab === 'barStock' ? 'Bar' : 'Bakery';
    const deptIngredients = ingredients.filter(item => normalizeStockDepartment(item.department) === dept);
    const computedMatrix = computeStockTableMatrix(
      deptIngredients,
      stockRecord,
      weekDays.map(day => format(day, 'yyyy-MM-dd'))
    );

    const data = deptIngredients.map(item => {
      const row: any = {
        'หมวดหมู่': item.category,
        'รายการสินค้า': item.name,
        'ยี่ห้อ': item.brand,
        'ขนาด/หน่วย': item.sizePerUnit,
        'จำนวนคงเหลือขั้นต่ำ': item.minStock,
        'จำนวนสั่งซื้อขั้นต่ำ': item.minOrder,
        'ผู้จัดจำหน่าย': item.supplier,
      };

      weekDays.forEach(day => {
        const dateKey = format(day, 'yyyy-MM-dd');
        const currentStockObj = computedMatrix[dateKey]?.[item.id] || {
          in: undefined,
          out: undefined,
          remaining: undefined,
        };
        
        row[`${format(day, 'EEE d/M')} เข้า`] = currentStockObj.in !== undefined ? currentStockObj.in : '-';
        row[`${format(day, 'EEE d/M')} เบิก`] = currentStockObj.out !== undefined ? currentStockObj.out : '-';
        row[`${format(day, 'EEE d/M')} คงเหลือ`] = currentStockObj.remaining !== undefined ? currentStockObj.remaining : '-';
      });

      return row;
    });

    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Stock Report');
    XLSX.writeFile(wb, `${dept}_Stock_Report_${format(dateRange.start, 'yyyy-MM-dd')}.xlsx`);
  };

  const handlePrint = () => {
    window.print();
  };

  const stockSummary = useMemo(() => {
    const canViewBar = canViewPage(user, 'bar_stock', roleTemplates);
    const canViewBakery = canViewPage(user, 'kitchen_stock', roleTemplates);
    const activeBranch = user?.branch || 'Rayong';

    const filteredIngredients = ingredients.filter(ing => {
      if (!isIngredientActive(ing, obsoleteMap, activeBranch)) return false;
      const normDept = normalizeStockDepartment(ing.department);
      if (normDept === 'Bar') return canViewBar;
      if (normDept === 'Bakery') return canViewBakery;
      return canViewBar || canViewBakery;
    });

    const summary = summarizeIngredientsStock(filteredIngredients, stockRecord, getTodayDateKey());
    return { lowStock: summary.lowCount, outOfStock: summary.outCount };
  }, [ingredients, stockRecord, user, roleTemplates, obsoleteMap]);

  if (!user) {
    return (
      <LoginForm 
        onLogin={(userData) => {
          const latestTemplates = getCachedRoleTemplates(userData.branch);
          setRoleTemplates(latestTemplates);
          setUser(userData);
          if (userData.targetTab && canAccessTab(userData, userData.targetTab, latestTemplates)) {
            setActiveTab(userData.targetTab);
          } else if (!canAccessTab(userData, 'home', latestTemplates)) {
            setActiveTab(getFirstAccessibleRoute(userData, latestTemplates) as any);
          } else {
            setActiveTab('home');
          }
          if (userData.app === 'prodcalc') {
            if (canAccessProdCalc(userData, latestTemplates)) {
              setCurrentApp('prodcalc');
            } else {
              alert('ขออภัย คุณไม่มีสิทธิ์เข้าใช้งาน ProdCalc (ต้องได้รับสิทธิ์ใน User Security Settings)');
              setCurrentApp('cafe');
            }
          } else if (userData.app === 'hellocrenn') {
            if (canAccessHelloCrenn(userData, latestTemplates)) {
              setCurrentApp('hellocrenn');
            } else {
              alert('ขออภัย คุณไม่มีสิทธิ์เข้าใช้งาน Hello, Crenn (ต้องได้รับสิทธิ์ใน User Security Settings)');
              setCurrentApp('cafe');
            }
          } else if (userData.app === 'leaveportal') {
            if (canAccessLeavePortal(userData, latestTemplates)) {
              setCurrentApp('leaveportal');
            } else {
              alert('ขออภัย คุณไม่มีสิทธิ์เข้าใช้งาน Leave Portal (ต้องได้รับสิทธิ์ใน User Security Settings)');
              setCurrentApp('cafe');
            }
          } else if (userData.app === 'sop') {
            if (canAccessSop(userData, latestTemplates)) {
              setCurrentApp('sop');
            } else {
              alert('ขออภัย คุณไม่มีสิทธิ์เข้าใช้งาน SOP (ต้องได้รับสิทธิ์ใน User Security Settings)');
              setCurrentApp('cafe');
            }
          } else if (userData.app === 'paysnap') {
            if (canAccessPaySnap(userData, latestTemplates)) {
              setCurrentApp('paysnap');
            } else {
              alert('ขออภัย คุณไม่มีสิทธิ์เข้าใช้งาน PaySnap (ต้องได้รับสิทธิ์ใน User Security Settings)');
              setCurrentApp('cafe');
            }
          } else {
            setCurrentApp('cafe');
          }
        }} 
      />
    );
  }

  const fallbackRoute = getFirstAccessibleRoute(user, roleTemplates);
  const canViewBarStock = canViewPage(user, 'bar_stock', roleTemplates);
  const canViewKitchenStock = canViewPage(user, 'kitchen_stock', roleTemplates);
  const allowedStockDepartments: ('Bar' | 'Bakery')[] =
    canViewBarStock || canViewKitchenStock
      ? [
          ...(canViewBarStock ? ['Bar' as const] : []),
          ...(canViewKitchenStock ? ['Bakery' as const] : []),
        ]
      : ['Bar', 'Bakery'];
  const openSettingsFromSubApp = canViewPage(user, 'userSettings', roleTemplates)
    ? () => {
        setCurrentApp('cafe');
        setActiveTab('userSettings');
      }
    : undefined;

  // ProdCalc Standalone App Mode
  if (currentApp === 'prodcalc') {
    const prodcalcTabPerms: {
      ingredients: PagePermission;
      recipes: PagePermission;
      reports: PagePermission;
    } = {
      ingredients: getPermissionLevel(user, 'prodcalc_ingredients', roleTemplates),
      recipes: getPermissionLevel(user, 'prodcalc_recipes', roleTemplates),
      reports: getPermissionLevel(user, 'prodcalc_reports', roleTemplates),
    };
    const hasAnyProdcalcTab =
      prodcalcTabPerms.ingredients !== 'hidden' ||
      prodcalcTabPerms.recipes !== 'hidden' ||
      prodcalcTabPerms.reports !== 'hidden';

    if (!canViewPage(user, 'prodcalc', roleTemplates) || !hasAnyProdcalcTab) {
      return (
        <div className="min-h-screen bg-brand-canvas flex flex-col items-center justify-center p-4">
          <div className="bg-white p-6 rounded-2xl shadow-md border border-brand-border max-w-md w-full text-center space-y-4">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto text-xl">⚠️</div>
            <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark">ไม่มีสิทธิ์เข้าถึง ProdCalc</h2>
            <p className="text-[10px] md:text-[11px] text-brand-muted leading-relaxed">ฟังก์ชันนี้สงวนไว้สำหรับผู้ที่ได้รับอนุญาตใน User Security Settings เท่านั้น</p>
            <button
              onClick={() => setCurrentApp('cafe')}
              className="w-full min-h-[44px] md:min-h-0 md:h-[32px] px-4 bg-brand-dark hover:bg-brand-dark-hover text-white rounded-[8px] font-semibold text-[12px] md:text-[11px] transition cursor-pointer"
            >
              กลับสู่ Cafe Management
            </button>
          </div>
        </div>
      );
    }
    return (
      <ProdCalcApp
        currentUser={{
          name: user.name,
          role: user.role,
          branch: user.branch || 'Rayong'
        }}
        isReadOnly={isReadOnlyPage(user, 'prodcalc', roleTemplates)}
        tabPermissions={prodcalcTabPerms}
        onSwitchToCafe={() => setCurrentApp('cafe')}
        onOpenSettings={openSettingsFromSubApp}
        onSwitchToHelloCrenn={canAccessHelloCrenn(user, roleTemplates) ? () => setCurrentApp('hellocrenn') : undefined}
        onSwitchToLeavePortal={canAccessLeavePortal(user, roleTemplates) ? () => setCurrentApp('leaveportal') : undefined}
        onSwitchToSop={canAccessSop(user, roleTemplates) ? () => setCurrentApp('sop') : undefined}
        onSwitchToPaySnap={canAccessPaySnap(user, roleTemplates) ? () => setCurrentApp('paysnap') : undefined}
        onLogout={() => {
          setUser(null);
          setCurrentApp('cafe');
        }}
      />
    );
  }

  // Hello, Crenn Standalone Sub-app Mode (GPS Auto Check-in)
  if (currentApp === 'hellocrenn') {
    const helloCrennTabPerms: {
      dashboard: PagePermission;
      scan: PagePermission;
      history: PagePermission;
      corrections: PagePermission;
      correctionsRequests: PagePermission;
      correctionsDevices: PagePermission;
      correctionsAudit: PagePermission;
      shifts: PagePermission;
      shiftsTemplates: PagePermission;
      shiftsEmployees: PagePermission;
      shiftsHolidays: PagePermission;
      settings: PagePermission;
    } = {
      dashboard: getPermissionLevel(user, 'hellocrenn_dashboard', roleTemplates),
      scan: getPermissionLevel(user, 'hellocrenn_scan', roleTemplates),
      history: getPermissionLevel(user, 'hellocrenn_history', roleTemplates),
      corrections: getPermissionLevel(user, 'hellocrenn_corrections', roleTemplates),
      correctionsRequests: getPermissionLevel(user, 'hellocrenn_corrections_requests', roleTemplates),
      correctionsDevices: getPermissionLevel(user, 'hellocrenn_corrections_devices', roleTemplates),
      correctionsAudit: getPermissionLevel(user, 'hellocrenn_corrections_audit', roleTemplates),
      shifts: getPermissionLevel(user, 'hellocrenn_shifts', roleTemplates),
      shiftsTemplates: getPermissionLevel(user, 'hellocrenn_shifts_templates', roleTemplates),
      shiftsEmployees: getPermissionLevel(user, 'hellocrenn_shifts_employees', roleTemplates),
      shiftsHolidays: getPermissionLevel(user, 'hellocrenn_shifts_holidays', roleTemplates),
      settings: getPermissionLevel(user, 'hellocrenn_settings', roleTemplates),
    };
    const hasCorrectionsTab =
      helloCrennTabPerms.corrections !== 'hidden' &&
      (helloCrennTabPerms.correctionsRequests !== 'hidden' ||
        helloCrennTabPerms.correctionsDevices !== 'hidden' ||
        helloCrennTabPerms.correctionsAudit !== 'hidden');
    const hasShiftsTab =
      helloCrennTabPerms.shifts !== 'hidden' &&
      (helloCrennTabPerms.shiftsTemplates !== 'hidden' ||
        helloCrennTabPerms.shiftsEmployees !== 'hidden' ||
        helloCrennTabPerms.shiftsHolidays !== 'hidden');
    const hasAnyHelloCrennTab =
      helloCrennTabPerms.dashboard !== 'hidden' ||
      helloCrennTabPerms.scan !== 'hidden' ||
      helloCrennTabPerms.history !== 'hidden' ||
      hasCorrectionsTab ||
      hasShiftsTab ||
      helloCrennTabPerms.settings !== 'hidden';

    if (!canViewPage(user, 'hellocrenn', roleTemplates) || !hasAnyHelloCrennTab) {
      return (
        <div className="min-h-screen bg-brand-canvas flex flex-col items-center justify-center p-4">
          <div className="bg-white p-6 rounded-2xl shadow-md border border-brand-border max-w-md w-full text-center space-y-4">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto text-xl">⚠️</div>
            <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark">ไม่มีสิทธิ์เข้าถึง Hello, Crenn</h2>
            <p className="text-[10px] md:text-[11px] text-brand-muted leading-relaxed">ฟังก์ชันนี้สงวนไว้สำหรับผู้ที่ได้รับอนุญาตใน User Security Settings เท่านั้น</p>
            <button
              onClick={() => setCurrentApp('cafe')}
              className="w-full min-h-[44px] md:min-h-0 md:h-[32px] px-4 bg-brand-dark hover:bg-brand-dark-hover text-white rounded-[8px] font-semibold text-[12px] md:text-[11px] transition cursor-pointer"
            >
              กลับสู่ Cafe Management
            </button>
          </div>
        </div>
      );
    }
    const canEditGeofence = canEditPage(user, 'hellocrenn_settings', roleTemplates);

    return (
      <HelloCrennApp
        currentUser={{
          name: user.name,
          role: user.role,
          branch: user.branch || 'Rayong'
        }}
        canEditGeofence={canEditGeofence}
        isReadOnly={isReadOnlyPage(user, 'hellocrenn', roleTemplates)}
        tabPermissions={helloCrennTabPerms}
        onSwitchToCafe={() => setCurrentApp('cafe')}
        onOpenSettings={openSettingsFromSubApp}
        onSwitchToProdCalc={canAccessProdCalc(user, roleTemplates) ? () => setCurrentApp('prodcalc') : undefined}
        onSwitchToLeavePortal={canAccessLeavePortal(user, roleTemplates) ? () => setCurrentApp('leaveportal') : undefined}
        onSwitchToSop={canAccessSop(user, roleTemplates) ? () => setCurrentApp('sop') : undefined}
        onSwitchToPaySnap={canAccessPaySnap(user, roleTemplates) ? () => setCurrentApp('paysnap') : undefined}
        onLogout={() => {
          setUser(null);
          setCurrentApp('cafe');
        }}
      />
    );
  }

  // Leave Portal Standalone Sub-app Mode
  if (currentApp === 'leaveportal') {
    const leavePortalTabPerms: {
      leaveDashboard: PagePermission;
      personnelLeave: PagePermission;
      leaveHistory: PagePermission;
    } = {
      leaveDashboard: getPermissionLevel(user, 'leaveDashboard', roleTemplates),
      personnelLeave: getPermissionLevel(user, 'personnelLeave', roleTemplates),
      leaveHistory: getPermissionLevel(user, 'leaveHistory', roleTemplates),
    };
    const hasAnyLeavePortalTab =
      leavePortalTabPerms.leaveDashboard !== 'hidden' ||
      leavePortalTabPerms.personnelLeave !== 'hidden' ||
      leavePortalTabPerms.leaveHistory !== 'hidden';

    if (!canViewPage(user, 'leaveportal', roleTemplates) || !hasAnyLeavePortalTab) {
      return (
        <div className="min-h-screen bg-brand-canvas flex flex-col items-center justify-center p-4">
          <div className="bg-white p-6 rounded-2xl shadow-md border border-brand-border max-w-md w-full text-center space-y-4">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto text-xl">⚠️</div>
            <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark">ไม่มีสิทธิ์เข้าถึง Leave Portal</h2>
            <p className="text-[10px] md:text-[11px] text-brand-muted leading-relaxed">ฟังก์ชันนี้สงวนไว้สำหรับผู้ที่ได้รับอนุญาตใน User Security Settings เท่านั้น</p>
            <button
              onClick={() => setCurrentApp('cafe')}
              className="w-full min-h-[44px] md:min-h-0 md:h-[32px] px-4 bg-brand-dark hover:bg-brand-dark-hover text-white rounded-[8px] font-semibold text-[12px] md:text-[11px] transition cursor-pointer"
            >
              กลับสู่ Cafe Management
            </button>
          </div>
        </div>
      );
    }

    return (
      <LeavePortalApp
        currentUser={{
          name: user.name,
          role: user.role,
          branch: user.branch || 'Rayong',
          permissions: user.permissions,
        }}
        isReadOnly={isReadOnlyPage(user, 'leaveportal', roleTemplates)}
        tabPermissions={leavePortalTabPerms}
        onSwitchToCafe={() => setCurrentApp('cafe')}
        onOpenSettings={openSettingsFromSubApp}
        onSwitchToProdCalc={canAccessProdCalc(user, roleTemplates) ? () => setCurrentApp('prodcalc') : undefined}
        onSwitchToHelloCrenn={canAccessHelloCrenn(user, roleTemplates) ? () => setCurrentApp('hellocrenn') : undefined}
        onSwitchToSop={canAccessSop(user, roleTemplates) ? () => setCurrentApp('sop') : undefined}
        onSwitchToPaySnap={canAccessPaySnap(user, roleTemplates) ? () => setCurrentApp('paysnap') : undefined}
        onLogout={() => {
          setUser(null);
          setCurrentApp('cafe');
        }}
      />
    );
  }

  // SOP Standalone Sub-app Mode (Standard Operating Procedure & R&D)
  if (currentApp === 'sop') {
    const sopTabPerms: {
      rndReport: PagePermission;
    } = {
      rndReport: getPermissionLevel(user, 'rndReport', roleTemplates),
    };
    const hasAnySopTab = sopTabPerms.rndReport !== 'hidden';

    if (!canViewPage(user, 'sop', roleTemplates) || !hasAnySopTab) {
      return (
        <div className="min-h-screen bg-brand-canvas flex flex-col items-center justify-center p-4">
          <div className="bg-white p-6 rounded-2xl shadow-md border border-brand-border max-w-md w-full text-center space-y-4">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto text-xl">⚠️</div>
            <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark">ไม่มีสิทธิ์เข้าถึง SOP</h2>
            <p className="text-[10px] md:text-[11px] text-brand-muted leading-relaxed">ฟังก์ชันนี้สงวนไว้สำหรับผู้ที่ได้รับอนุญาตใน User Security Settings เท่านั้น</p>
            <button
              onClick={() => setCurrentApp('cafe')}
              className="w-full min-h-[44px] md:min-h-0 md:h-[32px] px-4 bg-brand-dark hover:bg-brand-dark-hover text-white rounded-[8px] font-semibold text-[12px] md:text-[11px] transition cursor-pointer"
            >
              กลับสู่ Cafe Management
            </button>
          </div>
        </div>
      );
    }

    return (
      <SopApp
        currentUser={{
          name: user.name,
          role: user.role,
          branch: user.branch || 'Rayong',
          permissions: user.permissions,
        }}
        reports={rndReports}
        onSaveRnD={addRnDReport}
        onUpdateRnD={updateRnDReport}
        isReadOnly={isReadOnlyPage(user, 'sop', roleTemplates)}
        tabPermissions={sopTabPerms}
        onSwitchToCafe={() => setCurrentApp('cafe')}
        onOpenSettings={openSettingsFromSubApp}
        onSwitchToProdCalc={canAccessProdCalc(user, roleTemplates) ? () => setCurrentApp('prodcalc') : undefined}
        onSwitchToHelloCrenn={canAccessHelloCrenn(user, roleTemplates) ? () => setCurrentApp('hellocrenn') : undefined}
        onSwitchToLeavePortal={canAccessLeavePortal(user, roleTemplates) ? () => setCurrentApp('leaveportal') : undefined}
        onSwitchToPaySnap={canAccessPaySnap(user, roleTemplates) ? () => setCurrentApp('paysnap') : undefined}
        onLogout={() => {
          setUser(null);
          setCurrentApp('cafe');
        }}
      />
    );
  }

  // PaySnap Standalone Sub-app Mode (Payroll & Attendance Settlement)
  if (currentApp === 'paysnap') {
    const paySnapTabPerms: {
      runs: PagePermission;
      compensation: PagePermission;
      rules: PagePermission;
    } = {
      runs: getPermissionLevel(user, 'paysnap_runs', roleTemplates),
      compensation: getPermissionLevel(user, 'paysnap_compensation', roleTemplates),
      rules: getPermissionLevel(user, 'paysnap_rules', roleTemplates),
    };
    const hasAnyPaySnapTab =
      paySnapTabPerms.runs !== 'hidden' ||
      paySnapTabPerms.compensation !== 'hidden' ||
      paySnapTabPerms.rules !== 'hidden';

    if (!canViewPage(user, 'paysnap', roleTemplates) || !hasAnyPaySnapTab) {
      return (
        <div className="min-h-screen bg-brand-canvas flex flex-col items-center justify-center p-4">
          <div className="bg-white p-6 rounded-2xl shadow-md border border-brand-border max-w-md w-full text-center space-y-4">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto text-xl">⚠️</div>
            <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark">ไม่มีสิทธิ์เข้าถึง PaySnap</h2>
            <p className="text-[10px] md:text-[11px] text-brand-muted leading-relaxed">ฟังก์ชันคำนวณเงินเดือนสงวนไว้สำหรับผู้ที่ได้รับอนุญาตใน User Security Settings เท่านั้น</p>
            <button
              onClick={() => setCurrentApp('cafe')}
              className="w-full min-h-[44px] md:min-h-0 md:h-[32px] px-4 bg-brand-dark hover:bg-brand-dark-hover text-white rounded-[8px] font-semibold text-[12px] md:text-[11px] transition cursor-pointer"
            >
              กลับสู่ Cafe Management
            </button>
          </div>
        </div>
      );
    }

    return (
      <PaySnapApp
        currentUser={{
          name: user.name,
          role: user.role,
          branch: user.branch || 'Rayong',
          permissions: user.permissions,
        }}
        isReadOnly={isReadOnlyPage(user, 'paysnap', roleTemplates)}
        tabPermissions={paySnapTabPerms}
        onSwitchToCafe={() => setCurrentApp('cafe')}
        onOpenSettings={openSettingsFromSubApp}
        onSwitchToProdCalc={canAccessProdCalc(user, roleTemplates) ? () => setCurrentApp('prodcalc') : undefined}
        onSwitchToHelloCrenn={canAccessHelloCrenn(user, roleTemplates) ? () => setCurrentApp('hellocrenn') : undefined}
        onSwitchToLeavePortal={canAccessLeavePortal(user, roleTemplates) ? () => setCurrentApp('leaveportal') : undefined}
        onSwitchToSop={canAccessSop(user, roleTemplates) ? () => setCurrentApp('sop') : undefined}
        onLogout={() => {
          setUser(null);
          setCurrentApp('cafe');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-brand-canvas text-brand-dark font-sans overflow-x-clip">
      {/* Print Header */}
      <div className="print-header">
        <h1>Cafe Management - Weekly Report</h1>
        <p>Date: {format(dateRange.start, 'MMM d, yyyy')} - {format(dateRange.end, 'MMM d, yyyy')}</p>
      </div>

      {/* Header */}
      {activeTab !== 'home' && (
        <>
          <TopNav
            activeTab={activeTab}
            onNavigate={(tab) => handleTabNavigate(tab)}
            userName={user.name}
            userRole={user.role}
            userBranch={user.branch}
            user={user}
            onLogoClick={() => handleTabNavigate('home')}
            onAvatarClick={() => handleTabNavigate('userSettings')}
            onLogout={handleLogout}
            onSwitchApp={canAccessProdCalc(user, roleTemplates) ? () => setCurrentApp('prodcalc') : undefined}
            outCount={stockSummary.outOfStock}
            lowCount={stockSummary.lowStock}
            needPurchasing={stockSummary.outOfStock + stockSummary.lowStock}
            dbStatus={dbStatus}
          />
          <SupabaseStatusBar 
            dbStatus={dbStatus} 
            onSwitchApp={canAccessProdCalc(user, roleTemplates) ? () => requestSwitchApp('prodcalc') : undefined}
            onSwitchToHelloCrenn={canAccessHelloCrenn(user, roleTemplates) ? () => requestSwitchApp('hellocrenn') : undefined}
            onSwitchToLeavePortal={canAccessLeavePortal(user, roleTemplates) ? () => requestSwitchApp('leaveportal') : undefined}
            onSwitchToSop={canAccessSop(user, roleTemplates) ? () => requestSwitchApp('sop') : undefined}
            onSwitchToPaySnap={canAccessPaySnap(user, roleTemplates) ? () => requestSwitchApp('paysnap') : undefined}
          />
        </>
      )}

      {canAccessHelloCrenn(user, roleTemplates) && (
        <GlobalAttendanceReminder
          currentUser={{
            name: user.name,
            role: user.role,
            branch: user.branch || 'Rayong',
          }}
          canScanSelf={
            !isReadOnlyPage(user, 'hellocrenn', roleTemplates) &&
            getPermissionLevel(user, 'hellocrenn_scan', roleTemplates) === 'edit'
          }
          onOpenHelloCrenn={() => setCurrentApp('hellocrenn')}
        />
      )}

      {/* Main Content */}
      <main className={activeTab === 'home' ? "w-full pb-28 overflow-x-clip" : "max-w-md md:max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-6 lg:px-8 py-6 md:py-8 pb-28 overflow-x-clip"}>

        {activeTab === 'home' ? (
          !canAccessTab(user, 'home', roleTemplates) ? (
            <AccessDeniedPage
              onNavigate={handleTabNavigate}
              fallbackRoute={fallbackRoute !== 'home' ? fallbackRoute : ''}
              onLogout={handleLogout}
              pageName="หน้าหลัก / Dashboard"
            />
          ) : (
            <HomeScreen
              user={user}
              ingredients={ingredients}
              stockRecord={stockRecord}
              onNavigate={(tab) => setActiveTab(tab)}
              onLogout={() => setUser(null)}
              onSwitchApp={
                (app?: 'prodcalc' | 'hellocrenn' | 'leaveportal' | 'sop' | 'paysnap') => {
                  const target = app || 'prodcalc';
                  const allowed =
                    target === 'prodcalc'
                      ? canAccessProdCalc(user, roleTemplates)
                      : target === 'hellocrenn'
                        ? canAccessHelloCrenn(user, roleTemplates)
                        : target === 'leaveportal'
                          ? canAccessLeavePortal(user, roleTemplates)
                          : target === 'sop'
                            ? canAccessSop(user, roleTemplates)
                            : canAccessPaySnap(user, roleTemplates);
                  if (allowed) {
                    setCurrentApp(target);
                  }
                }
              }
              dbStatus={dbStatus === 'offline' ? 'offline' : dbStatus === 'connected' ? 'connected' : 'checking'}
              onChangeBranch={(newBranch) => {
                setUser(prev => prev ? { ...prev, branch: newBranch } : null);
              }}
              hasPermission={hasPermission}
            />
          )
        ) : activeTab === 'dashboard' ? (
          !canViewPage(user, 'dashboard', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="Dashboard" />
          ) : (
            <Dashboard 
              ingredients={ingredients} 
              stockRecord={stockRecord} 
              allowedDepartments={allowedStockDepartments}
              branch={user?.branch || 'Rayong'}
            />
          )
        ) : activeTab === 'bakeryPlan' ? (
          !canAccessTab(user, 'bakeryPlan', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="แผนงาน Bakery" />
          ) : (
            <BakeryPlan 
              isReadOnly={isReadOnlyPage(user, 'bakeryPlan', roleTemplates)} branch={user?.branch}
              subTabPermissions={{
                production: getPermissionLevel(user, 'bakeryPlan_production', roleTemplates),
                sales: getPermissionLevel(user, 'bakeryPlan_sales', roleTemplates),
              }}
              onSave={(weekLabel) => addLog('บันทึกแผนงาน Bakery', 'บันทึกแผนงาน Bakery สัปดาห์ที่ ' + weekLabel)}
            />
          )
        ) : activeTab === 'barReceiving' ? (
          !canViewPage(user, 'bar_receiving', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายงานตรวจรับวัตถุดิบ บาร์" />
          ) : (
            <BarReceiving 
              ingredients={ingredients} 
              receivingRecords={receivingRecords} 
              onAddRecord={handleAddReceivingRecord} 
              onDeleteRecord={handleDeleteReceivingRecord} 
              isReadOnly={isReadOnlyPage(user, 'bar_receiving', roleTemplates)}
              branch={user?.branch || 'Rayong'}
            />
          )
        ) : activeTab === 'bakeryReceiving' ? (
          !canViewPage(user, 'kitchen_receiving', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายงานตรวจรับวัตถุดิบ ครัว" />
          ) : (
            <BarReceiving 
              ingredients={ingredients} 
              receivingRecords={receivingRecords} 
              onAddRecord={handleAddReceivingRecord} 
              onDeleteRecord={handleDeleteReceivingRecord} 
              isReadOnly={isReadOnlyPage(user, 'kitchen_receiving', roleTemplates)}
              department="Bakery"
              branch={user?.branch || 'Rayong'}
            />
          )
        ) : activeTab === 'barDailyCount' ? (
          !canViewPage(user, 'bar_stockcount', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายงานตรวจนับสต็อก บาร์" />
          ) : (
            <DailyStockCount 
              ingredients={ingredients.filter(ing => normalizeStockDepartment(ing.department) === 'Bar')}
              stockRecord={stockRecord}
              receivingRecords={receivingRecords}
              department="Bar"
              onSubmit={(date, counts) => handleSubmitDailyCount(date, counts, 'Bar')}
              onSubmitCorrectionRequest={handleCreateStockCorrectionRequest}
              pendingCorrectionCount={stockCorrectionRequests.filter(r => r.status === 'pending').length}
              onOpenCorrectionHistory={() => {
                setAuditStockInitialTab('stockCorrections');
                handleTabNavigate('stockSubmitHistory');
              }}
              isReadOnly={isReadOnlyPage(user, 'bar_stockcount', roleTemplates)}
              branch={user?.branch || 'Rayong'}
            />
          )
        ) : activeTab === 'bakeryDailyCount' ? (
          !canViewPage(user, 'kitchen_stockcount', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายงานตรวจนับสต็อก ครัว" />
          ) : (
            <DailyStockCount 
              ingredients={ingredients.filter(ing => normalizeStockDepartment(ing.department) === 'Bakery')}
              stockRecord={stockRecord}
              receivingRecords={receivingRecords}
              department="Bakery"
              onSubmit={(date, counts) => handleSubmitDailyCount(date, counts, 'Bakery')}
              onSubmitCorrectionRequest={handleCreateStockCorrectionRequest}
              pendingCorrectionCount={stockCorrectionRequests.filter(r => r.status === 'pending').length}
              onOpenCorrectionHistory={() => {
                setAuditStockInitialTab('stockCorrections');
                handleTabNavigate('stockSubmitHistory');
              }}
              isReadOnly={isReadOnlyPage(user, 'kitchen_stockcount', roleTemplates)}
              branch={user?.branch || 'Rayong'}
            />
          )
        ) : activeTab === 'logs' ? (
          !canViewPage(user, 'history_edit', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="ประวัติการแก้ไขข้อมูล" />
          ) : (
            <AuditLog
              logs={logs}
              checklistRecords={checklistRecords}
              receivingRecords={receivingRecords}
              ingredients={ingredients}
              stockRecord={stockRecord}
              stockCorrectionRequests={stockCorrectionRequests}
              initialTab="logs"
              onDeleteReceivingRecord={handleDeleteReceivingRecord}
              onRollbackStockSubmit={handleRollbackStockSubmit}
              onQuickEditStockSubmit={handleQuickEditStockSubmit}
              onCreateStockCorrectionRequest={handleCreateStockCorrectionRequest}
              onApproveStockCorrectionRequest={handleApproveStockCorrectionRequest}
              onRejectStockCorrectionRequest={handleRejectStockCorrectionRequest}
              isReadOnly={isReadOnlyPage(user, 'history_edit', roleTemplates)}
              branch={user?.branch || 'Rayong'}
              user={user}
              roleTemplates={roleTemplates}
            />
          )
        ) : activeTab === 'stockSubmitHistory' ? (
          !canViewPage(user, 'history_stock', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="ประวัติการส่งยอดสต็อก" />
          ) : (
            <AuditLog
              logs={logs}
              checklistRecords={checklistRecords}
              receivingRecords={receivingRecords}
              ingredients={ingredients}
              stockRecord={stockRecord}
              stockCorrectionRequests={stockCorrectionRequests}
              initialTab={auditStockInitialTab}
              onDeleteReceivingRecord={handleDeleteReceivingRecord}
              onRollbackStockSubmit={handleRollbackStockSubmit}
              onQuickEditStockSubmit={handleQuickEditStockSubmit}
              onCreateStockCorrectionRequest={handleCreateStockCorrectionRequest}
              onApproveStockCorrectionRequest={handleApproveStockCorrectionRequest}
              onRejectStockCorrectionRequest={handleRejectStockCorrectionRequest}
              isReadOnly={isReadOnlyPage(user, 'history_stock', roleTemplates)}
              branch={user?.branch || 'Rayong'}
              user={user}
              roleTemplates={roleTemplates}
            />
          )
        ) : activeTab === 'checklistHistory' ? (
          !canViewPage(user, 'history_checkin', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="ประวัติ Check-in & Out" />
          ) : (
            <AuditLog
              logs={logs}
              checklistRecords={checklistRecords}
              receivingRecords={receivingRecords}
              ingredients={ingredients}
              stockRecord={stockRecord}
              stockCorrectionRequests={stockCorrectionRequests}
              initialTab="checklist"
              onDeleteReceivingRecord={handleDeleteReceivingRecord}
              onRollbackStockSubmit={handleRollbackStockSubmit}
              onQuickEditStockSubmit={handleQuickEditStockSubmit}
              onCreateStockCorrectionRequest={handleCreateStockCorrectionRequest}
              onApproveStockCorrectionRequest={handleApproveStockCorrectionRequest}
              onRejectStockCorrectionRequest={handleRejectStockCorrectionRequest}
              isReadOnly={isReadOnlyPage(user, 'history_checkin', roleTemplates)}
              branch={user?.branch || 'Rayong'}
              user={user}
              roleTemplates={roleTemplates}
            />
          )
        ) : activeTab === 'receivingHistory' ? (
          !canViewPage(user, 'history_receiving', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="ประวัติการตรวจรับวัตถุดิบ" />
          ) : (
            <AuditLog
              logs={logs}
              checklistRecords={checklistRecords}
              receivingRecords={receivingRecords}
              ingredients={ingredients}
              stockRecord={stockRecord}
              stockCorrectionRequests={stockCorrectionRequests}
              initialTab="receiving"
              onDeleteReceivingRecord={handleDeleteReceivingRecord}
              onRollbackStockSubmit={handleRollbackStockSubmit}
              onQuickEditStockSubmit={handleQuickEditStockSubmit}
              onCreateStockCorrectionRequest={handleCreateStockCorrectionRequest}
              onApproveStockCorrectionRequest={handleApproveStockCorrectionRequest}
              onRejectStockCorrectionRequest={handleRejectStockCorrectionRequest}
              isReadOnly={isReadOnlyPage(user, 'history_receiving', roleTemplates)}
              branch={user?.branch || 'Rayong'}
              user={user}
              roleTemplates={roleTemplates}
            />
          )
        ) : activeTab === 'bakeryPlanHistory' ? (
          !canViewPage(user, 'history_bakery', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="ประวัติแผนงาน Bakery" />
          ) : (
            <BakeryPlanHistory onBack={() => setActiveTab('home')} branch={user?.branch || 'Rayong'} />
          )
        ) : activeTab === 'barChecklist' ? (
          !canViewPage(user, 'bar_checkin', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="Check-in & Out บาร์" />
          ) : (
            <BarChecklist ingredients={ingredients} onSave={handleSaveChecklist} user={user} checklistRecords={checklistRecords} isReadOnly={isReadOnlyPage(user, 'bar_checkin', roleTemplates)} />
          )
        ) : activeTab === 'bakeryChecklist' ? (
          !canViewPage(user, 'kitchen_checkin', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="Check-in & Out ครัว" />
          ) : (
            <BakeryChecklist onSave={handleSaveChecklist} user={user} checklistRecords={checklistRecords} isReadOnly={isReadOnlyPage(user, 'kitchen_checkin', roleTemplates)} />
          )
        ) : activeTab === 'barWaste' ? (
          !canViewPage(user, 'bar_coffeeWaste', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายงาน Waste เมล็ดกาแฟ" />
          ) : (
            <BarWasteReport ingredients={ingredients} checklistRecords={checklistRecords} branch={user?.branch || 'Rayong'} />
          )
        ) : activeTab === 'barWasteLog' ? (
          !canViewPage(user, 'bar_waste', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายงาน Waste บาร์" />
          ) : (
            <WasteReport department="Bar" ingredients={ingredients} wasteLogs={wasteLogs} currentUser={user?.name || 'Unknown'} onSave={addWasteLog} onUpdate={updateWasteLog} onBack={() => setActiveTab('home')} branch={user?.branch || 'Rayong'} isReadOnly={isReadOnlyPage(user, 'bar_waste', roleTemplates)} />
          )
        ) : activeTab === 'bakeryWasteLog' ? (
          !canViewPage(user, 'kitchen_waste', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายงาน Waste ครัว" />
          ) : (
            <WasteReport department="Bakery" ingredients={ingredients} wasteLogs={wasteLogs} currentUser={user?.name || 'Unknown'} onSave={addWasteLog} onUpdate={updateWasteLog} onBack={() => setActiveTab('home')} branch={user?.branch || 'Rayong'} isReadOnly={isReadOnlyPage(user, 'kitchen_waste', roleTemplates)} />
          )
        ) : activeTab === 'maintenanceReport' ? (
          !canViewPage(user, 'maintenanceReport', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="แจ้งซ่อม / บำรุงรักษา" />
          ) : (
            <MaintenanceReport 
              currentUser={user?.name || 'Admin'} 
              onBack={() => handleTabNavigate('home')} 
              branch={user?.branch || 'Rayong'} 
              isReadOnly={isReadOnlyPage(user, 'maintenanceReport', roleTemplates)}
            />
          )
        ) : activeTab === 'orderedItems' ? (
          !canViewPage(user, 'orderedItems', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="รายการที่สั่งซื้อแล้ว" />
          ) : (
            <OrderedItemsReport
              user={user}
              branch={user?.branch || 'Rayong'}
              onNavigate={(tab) => handleTabNavigate(tab)}
              onBack={() => handleTabNavigate('home')}
              ingredients={ingredients}
              stockRecord={stockRecord}
              allowedDepartments={allowedStockDepartments}
              isReadOnly={isReadOnlyPage(user, 'orderedItems', roleTemplates)}
            />
          )
        ) : activeTab === 'barPurchasing' ? (
          !canViewPage(user, 'purchasing', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="Purchasing (สั่งซื้อ)" />
          ) : (
            <PurchasingReport 
              ingredients={ingredients} 
              stockRecord={stockRecord} 
              onBack={() => setActiveTab('home')} 
              branch={user?.branch || 'Rayong'}
              allowedDepartments={allowedStockDepartments}
              user={user}
              isReadOnly={isReadOnlyPage(user, 'purchasing', roleTemplates)}
            />
          )
        ) : activeTab === 'dailySales' ? (
          !canViewPage(user, 'dailySales', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="บันทึกยอดขายประจำวัน (Daily Sales)" />
          ) : (
            <DailySalesRecord
              user={user}
              branch={user?.branch}
              onNavigate={(tab) => handleTabNavigate(tab)}
              onDirtyChange={setIsDailySalesDirty}
              registerSaveHandler={(handler) => {
                dailySalesHandlerRef.current = handler;
              }}
              isReadOnly={isReadOnlyPage(user, 'dailySales', roleTemplates)}
            />
          )
        ) : activeTab === 'dailyBakery' ? (
          !canViewPage(user, 'dailyBakery', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="บันทึกจำนวนขนมประจำวัน (Daily Bakery)" />
          ) : (
            <DailyBakeryRecord
              user={user}
              branch={user?.branch}
              onNavigate={(tab) => handleTabNavigate(tab)}
              onDirtyChange={setIsDailyBakeryDirty}
              registerSaveHandler={(handler) => {
                dailyBakeryHandlerRef.current = handler;
              }}
              isReadOnly={isReadOnlyPage(user, 'dailyBakery', roleTemplates)}
            />
          )
        ) : activeTab === 'userSettings' ? (
          !canViewPage(user, 'userSettings', roleTemplates) ? (
            <AccessDeniedPage onNavigate={handleTabNavigate} fallbackRoute={fallbackRoute} pageName="User Security Settings" />
          ) : (
            <UserSettings
              currentUser={user}
              user={user}
              onCurrentUserUpdated={setUser}
              branch={user?.branch || 'Rayong'}
              onNavigate={handleTabNavigate}
              isReadOnly={isReadOnlyPage(user, 'userSettings', roleTemplates)}
              onRoleTemplatesUpdated={setRoleTemplates}
            />
          )
        ) : !(activeTab === 'barStock' ? canViewPage(user, 'bar_stock', roleTemplates) : canViewPage(user, 'kitchen_stock', roleTemplates)) ? (
          <AccessDeniedPage
            onNavigate={handleTabNavigate}
            fallbackRoute={fallbackRoute}
            pageName={activeTab === 'barStock' ? 'สรุป Stock บาร์' : 'สรุป Stock ครัว'}
          />
        ) : (
          <div ref={stockExportRef}>
            {/* ── HEADER CARD (Matches DailyBakeryRecord Layout & Style) ── */}
            <div className="bg-white rounded-2xl shadow-[0_2px_8px_rgba(var(--brand-accent-rgb),0.08)] border border-brand-border p-4 sm:p-5 mb-3">
              {/* ROW 1: Title (left) + Period Navigation (right) */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 w-full">
                {/* LEFT: Icon + Title + Badge + Subtitle */}
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-[10px] bg-brand-tint flex items-center justify-center text-brand-accent-text border border-brand-border/50 shadow-xs shrink-0">
                    {activeTab === 'barStock' ? <Package size={18} /> : <UtensilsCrossed size={18} />}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <h1 className="text-[14px] md:text-[15px] font-[700] text-brand-dark tracking-tight leading-snug">
                        {activeTab === 'barStock' ? 'สรุป Stock บาร์' : 'สรุป Stock ครัว'}
                      </h1>
                      <span className="text-[10px] md:text-[11px] font-[600] text-brand-accent-text bg-brand-tint px-[7px] py-[2px] rounded-[5px] border border-brand-border whitespace-nowrap">
                        สาขา {user?.branch || 'Rayong'}
                      </span>
                    </div>
                    <p className="text-[10px] md:text-[11px] text-brand-muted mt-0.5 leading-relaxed">
                      {activeTab === 'barStock' ? 'ภาพรวมการใช้วัตถุดิบสต็อกบาร์และยอดคงเหลือ' : 'ภาพรวมการใช้วัตถุดิบสต็อกครัวและยอดคงเหลือ'}
                    </p>
                  </div>
                </div>

                {/* RIGHT: Period Navigation [วันนี้] + [<] สัปดาห์: ... [>] */}
                <div className="flex items-center gap-1.5 self-start md:self-auto flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                      const w = startOfWeek(today, { weekStartsOn: 1 });
                      setStockWeek(w);
                      const diff = differenceInDays(today, w);
                      setStockActiveChunkIdx(Math.max(0, Math.min(6, diff)));
                    }}
                    className="flex items-center gap-1 bg-white border border-brand-border hover:bg-brand-canvas text-brand-dark text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[30px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap shrink-0"
                    title="ไปยังสัปดาห์ปัจจุบัน / วันนี้"
                  >
                    <Calendar size={13} className="text-brand-accent-text" />
                    <span>วันนี้</span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setStockWeek(prev => subWeeks(prev, 1))}
                      className="w-[38px] h-[38px] md:w-[30px] md:h-[30px] rounded-[8px] bg-white border border-brand-border hover:bg-brand-tint text-brand-accent-text flex items-center justify-center transition-colors cursor-pointer shadow-2xs shrink-0"
                      title="สัปดาห์ก่อนหน้า"
                    >
                      <ChevronLeft size={14} />
                    </button>

                    <span className="h-[38px] md:h-[30px] inline-flex items-center text-[10px] md:text-[11px] font-[600] text-brand-dark bg-brand-tint px-3 rounded-[8px] border border-brand-border/40 whitespace-nowrap shadow-2xs tabular-nums">
                      สัปดาห์: {format(stockWeek, 'd MMM', { locale: th })} - {format(addDays(stockWeek, 6), 'd MMM yyyy', { locale: th })}
                    </span>

                    <button
                      type="button"
                      onClick={() => setStockWeek(prev => addWeeks(prev, 1))}
                      className="w-[38px] h-[38px] md:w-[30px] md:h-[30px] rounded-[8px] bg-white border border-brand-border hover:bg-brand-tint text-brand-accent-text flex items-center justify-center transition-colors cursor-pointer shadow-2xs shrink-0"
                      title="สัปดาห์ถัดไป"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>
              </div>

              {/* DIVIDER BETWEEN ROW 1 AND ROW 2 */}
              <div className="h-[1px] bg-brand-canvas my-3 w-full" />

              {/* ROW 2: View Mode Dropdown + Chunks (Left) + Action Buttons (Right) */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 w-full pt-0.5">
                {/* LEFT: View Mode Dropdown + Day/Chunk Selector */}
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                  <span className="text-[10px] md:text-[11px] font-medium text-brand-muted whitespace-nowrap">มุมมอง:</span>

                  {/* Dropdown list for View Mode */}
                  <div className="relative">
                    <select
                      value={stockViewMode}
                      onChange={(e) => {
                        const mode = e.target.value as '1day' | '2days' | '3days' | 'week';
                        setStockViewMode(mode);
                        if (mode === '1day') {
                          const now = new Date();
                          const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
                          const diff = differenceInDays(today, stockWeek);
                          setStockActiveChunkIdx(diff >= 0 && diff <= 6 ? diff : 0);
                        } else {
                          setStockActiveChunkIdx(0);
                        }
                      }}
                      className="appearance-none bg-white hover:bg-brand-canvas border border-brand-border hover:border-brand-accent text-brand-dark text-[10px] md:text-[11px] font-medium rounded-[8px] pl-3 pr-8 py-[6px] h-[38px] md:h-[32px] outline-none focus:ring-1 focus:ring-brand-accent focus:border-brand-accent transition-colors cursor-pointer shadow-2xs"
                    >
                      <option value="1day">1 วัน</option>
                      <option value="2days">2 วัน</option>
                      <option value="3days">3 วัน</option>
                      <option value="week">กำหนดแบบสัปดาห์</option>
                    </select>
                    <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-brand-accent-text pointer-events-none" />
                  </div>

                  {/* Chunk / Day selector buttons on SAME ROW */}
                  {stockViewMode === '1day' && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {stockWeekDays.map((d, i) => (
                        <button
                          key={d.dateStr}
                          type="button"
                          onClick={() => setStockActiveChunkIdx(i)}
                          className={`min-h-[34px] md:min-h-0 px-2.5 md:px-2 py-1 rounded-[6px] text-[10px] md:text-[11px] font-semibold transition-all cursor-pointer ${
                            stockActiveChunkIdx === i
                              ? 'bg-brand-tint text-brand-accent-text border border-brand-accent'
                              : 'bg-white text-brand-muted border border-brand-border hover:bg-brand-canvas'
                          }`}
                        >
                          {d.shortDay}
                        </button>
                      ))}
                    </div>
                  )}

                  {stockViewMode === '2days' && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {[
                        { idx: 0, label: 'จ.-อ.' },
                        { idx: 1, label: 'พ.-พฤ.' },
                        { idx: 2, label: 'ศ.-ส.' },
                        { idx: 3, label: 'อา.' },
                      ].map(chunk => (
                        <button
                          key={chunk.idx}
                          type="button"
                          onClick={() => setStockActiveChunkIdx(chunk.idx)}
                          className={`min-h-[34px] md:min-h-0 px-2.5 md:px-2 py-1 rounded-[6px] text-[10px] md:text-[11px] font-semibold transition-all cursor-pointer ${
                            stockActiveChunkIdx === chunk.idx
                              ? 'bg-brand-tint text-brand-accent-text border border-brand-accent'
                              : 'bg-white text-brand-muted border border-brand-border hover:bg-brand-canvas'
                          }`}
                        >
                          {chunk.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {stockViewMode === '3days' && (
                    <div className="flex items-center gap-1 flex-wrap">
                      {[
                        { idx: 0, label: 'จ.-พ.' },
                        { idx: 1, label: 'พฤ.-ส.' },
                        { idx: 2, label: 'อา.' },
                      ].map(chunk => (
                        <button
                          key={chunk.idx}
                          type="button"
                          onClick={() => setStockActiveChunkIdx(chunk.idx)}
                          className={`min-h-[34px] md:min-h-0 px-2.5 md:px-2 py-1 rounded-[6px] text-[10px] md:text-[11px] font-semibold transition-all cursor-pointer ${
                            stockActiveChunkIdx === chunk.idx
                              ? 'bg-brand-tint text-brand-accent-text border border-brand-accent'
                              : 'bg-white text-brand-muted border border-brand-border hover:bg-brand-canvas'
                          }`}
                        >
                          {chunk.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {stockViewMode === 'week' && (
                    <div className="flex items-center gap-1 text-[10px] md:text-[11px] font-semibold text-brand-accent-text bg-brand-tint px-2.5 py-1.5 md:px-2 md:py-1 rounded-[6px] border border-brand-border">
                      <span>จ.-อา. (7 วัน)</span>
                    </div>
                  )}
                </div>

                {/* RIGHT: Action Buttons */}
                <div className="flex items-center gap-1.5 w-full lg:w-auto lg:ml-auto relative flex-wrap justify-start lg:justify-end" data-export-ignore="true">
                  {canEditPage(user, activeTab === 'barStock' ? 'bar_stock' : 'kitchen_stock', roleTemplates) && (
                    <>
                      <input 
                        type="file" 
                        ref={fileInputRef} 
                        className="hidden" 
                        accept=".xlsx, .xls, .csv" 
                        onChange={handleFileUpload} 
                      />
                      {/* 1. โหลดเทมเพลต */}
                      <button
                        type="button"
                        onClick={async () => {
                          const ws = XLSX.utils.json_to_sheet([
                            { 
                              'ชื่อสินค้า': 'เมล็ดกาแฟคั่วกลาง', 
                              'ยี่ห้อ': 'Crenn', 
                              'หมวดหมู่': 'เมล็ดกาแฟ',
                              'ขนาด/หน่วย': '1000',
                              'หน่วย': 'g',
                              'คงเหลือขั้นต่ำ': 2000,
                              'สั่งซื้อขั้นต่ำ': 5000,
                              'ผู้จัดจำหน่าย': 'Supplier A',
                              'แผนก': 'Bar',
                              'รูปภาพ': ''
                            },
                            { 
                              'ชื่อสินค้า': 'แป้งเค้ก', 
                              'ยี่ห้อ': 'ตราพัด', 
                              'หมวดหมู่': 'แป้ง',
                              'ขนาด/หน่วย': '1',
                              'หน่วย': 'ถุง',
                              'คงเหลือขั้นต่ำ': 5,
                              'สั่งซื้อขั้นต่ำ': 10,
                              'ผู้จัดจำหน่าย': 'Supplier B',
                              'แผนก': 'Bakery',
                              'รูปภาพ': ''
                            }
                          ]);
                          const wb = XLSX.utils.book_new();
                          XLSX.utils.book_append_sheet(wb, ws, "Template");
                          XLSX.writeFile(wb, "Ingredient_Template.xlsx");
                        }}
                        className="flex items-center gap-1 bg-white border border-brand-border hover:bg-brand-canvas text-brand-dark text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                        title="ดาวน์โหลดไฟล์ตัวอย่างเทมเพลต Excel"
                      >
                        <Download size={13} className="text-brand-accent-text" />
                        <span>โหลดเทมเพลต</span>
                      </button>

                      {/* 2. นำเข้า */}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-1 bg-white border border-brand-border hover:bg-brand-canvas text-brand-dark text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                        title="นำเข้ารายการวัตถุดิบจากไฟล์ Excel (.xlsx, .xls, .csv)"
                      >
                        <Upload size={13} className="text-brand-accent-text" />
                        <span>นำเข้า</span>
                      </button>
                    </>
                  )}

                  {/* 3. ส่งออก Dropdown (Available for both Read and Edit) */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsExportDropdownOpen(!isExportDropdownOpen);
                      }}
                      className="flex items-center gap-1 bg-white border border-brand-border hover:bg-brand-canvas text-brand-dark text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                      title="ส่งออกข้อมูล (Excel, รูปภาพ .png, PDF)"
                    >
                      <Download size={13} className="text-brand-accent-text" />
                      <span>ส่งออก</span>
                      <ChevronDown size={11} className={cn("text-brand-accent-text transition-transform duration-150", isExportDropdownOpen && "rotate-180")} />
                    </button>
                    
                    {isExportDropdownOpen && (
                      <div className="absolute right-0 mt-1.5 w-44 md:w-40 bg-white rounded-xl shadow-lg border border-brand-border py-1 z-50 animate-in fade-in zoom-in-95 duration-100 text-brand-dark">
                        <button
                          type="button"
                          onClick={() => {
                            exportExcel();
                            setIsExportDropdownOpen(false);
                          }}
                          className="w-full px-3 py-2.5 md:py-2 text-left text-[10px] md:text-[11px] font-medium text-brand-dark hover:bg-brand-tint flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <Download size={13} className="text-brand-accent-text" />
                          <span>Excel (.xlsx)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsExportDropdownOpen(false);
                            exportElementToPng({
                              targetRef: stockExportRef,
                              fileName: `CRENN_${activeTab === 'barStock' ? 'Bar' : 'Kitchen'}_Stock_${user?.branch || 'Rayong'}_${format(stockWeek, 'yyyyMMdd')}`,
                              backgroundColor: '#F7F7F5',
                            });
                          }}
                          className="w-full px-3 py-2.5 md:py-2 text-left text-[10px] md:text-[11px] font-medium text-brand-dark hover:bg-brand-tint flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <ImageIcon size={13} className="text-brand-accent-text" />
                          <span>รูปภาพ (.png)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handlePrint();
                            setIsExportDropdownOpen(false);
                          }}
                          className="w-full px-3 py-2.5 md:py-2 text-left text-[10px] md:text-[11px] font-medium text-brand-dark hover:bg-brand-tint flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          <Printer size={13} className="text-brand-accent-text" />
                          <span>PDF / พิมพ์</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {canEditPage(user, activeTab === 'barStock' ? 'bar_stock' : 'kitchen_stock', roleTemplates) && (
                    <>
                      {/* 4. บันทึกข้อมูล */}
                      <button
                        type="button"
                        onClick={handleSaveStock}
                        disabled={isSavingStock}
                        className={`flex items-center gap-1.5 text-white text-[10px] md:text-[11px] font-[600] rounded-[8px] px-3.5 py-[6px] h-[38px] md:h-[32px] transition-all shadow-xs disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                          justSavedStock
                            ? 'bg-emerald-600 hover:bg-emerald-700 ring-2 ring-emerald-400/50'
                            : isStockDirty 
                              ? 'bg-brand-dark-hover hover:bg-brand-dark-hover ring-2 ring-amber-400/70' 
                              : 'bg-brand-dark hover:bg-brand-dark-hover'
                        }`}
                        title="บันทึกข้อมูลสต็อก"
                      >
                        {isSavingStock ? (
                          <>
                            <Loader2 size={13} className="animate-spin" />
                            <span>กำลังบันทึก...</span>
                          </>
                        ) : justSavedStock ? (
                          <>
                            <CheckCircle2 size={13} className="text-white" />
                            <span>บันทึกสำเร็จ</span>
                          </>
                        ) : (
                          <>
                            <Save size={13} />
                            <span>บันทึกข้อมูล</span>
                            {isStockDirty && (
                              <span 
                                className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse ml-0.5" 
                                title="มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก" 
                              />
                            )}
                          </>
                        )}
                      </button>

                      <button
                        onClick={() => setIsFormOpen(true)}
                        className="flex items-center gap-1.5 bg-brand-dark text-white px-3.5 h-[38px] md:h-[32px] rounded-[8px] text-[10px] md:text-[11px] font-semibold hover:bg-brand-dark-hover transition-all shadow-xs cursor-pointer whitespace-nowrap"
                      >
                        <Plus size={14} strokeWidth={2.5} />
                        <span>เพิ่มรายการวัตถุดิบ</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Main Table */}
            <StockTable 
              ingredients={ingredients.filter(ing => normalizeStockDepartment(ing.department) === (activeTab === 'barStock' ? 'Bar' : 'Bakery'))}
              stockRecord={stockRecord}
              dateRange={dateRange}
              onUpdateStock={handleUpdateStock}
              onClearIngredientWeek={handleClearIngredientWeek}
              onClearDay={handleClearDay}
              onDeleteIngredient={handleDeleteIngredient}
              onEditIngredient={setEditingIngredient}
              userRole={user.role}
              isReadOnly={isReadOnlyPage(user, activeTab === 'barStock' ? 'bar_stock' : 'kitchen_stock', roleTemplates)}
              branch={user?.branch || 'Rayong'}
            />
          </div>
        )}

        {/* Bottom Actions Zone */}
        <div className="mt-12 pt-6 border-t border-brand-border flex items-center justify-end print:hidden">
          <button 
            id="scroll-to-top-btn"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-1.5 text-brand-accent-text hover:text-brand-dark bg-white hover:bg-brand-tint border border-brand-border px-3.5 h-[38px] md:h-[32px] rounded-[8px] text-[10px] md:text-[11px] font-semibold transition-all shadow-xs hover:shadow active:scale-95 duration-150 cursor-pointer"
          >
            <ChevronUp size={15} />
            เลื่อนขึ้นบนสุด
          </button>
        </div>

      </main>

      {isFormOpen && canEditPage(user, activeTab === 'bakeryStock' ? 'kitchen_stock' : 'bar_stock', roleTemplates) && (
        <IngredientForm 
          defaultDepartment={activeTab === 'bakeryStock' ? 'Bakery' : 'Bar'}
          onSubmit={handleAddIngredient} 
          onClose={() => setIsFormOpen(false)} 
        />
      )}

      {editingIngredient && canEditPage(user, editingIngredient.department === 'Bakery' ? 'kitchen_stock' : 'bar_stock', roleTemplates) && (
        <IngredientForm
          initialData={editingIngredient}
          defaultDepartment={activeTab === 'bakeryStock' ? 'Bakery' : 'Bar'}
          onSubmit={handleEditIngredient}
          onClose={() => setEditingIngredient(null)}
        />
      )}

      
      {/* Stock Import Preview Modal */}
      {stockImportPreviewData && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl border border-brand-border animate-in zoom-in-95 duration-200">
            <div className="p-4 sm:p-5 border-b border-brand-border-light flex justify-between items-center bg-brand-surface-subtle">
              <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark flex items-center gap-2">
                <FileUp size={17} className="text-brand-accent-text" />
                ยืนยันการนำเข้าสต็อก
              </h2>
              <button 
                onClick={() => setStockImportPreviewData(null)}
                className="text-brand-muted hover:text-brand-dark transition-colors p-1.5 rounded-lg hover:bg-brand-tint cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            
            <div className="p-4 sm:p-5">
              <p className="text-[10px] md:text-[11px] text-brand-dark mb-3 leading-relaxed">
                พบข้อมูลยอดสต็อกของสัปดาห์นี้ทั้งหมด <span className="font-bold text-emerald-600 tabular-nums">{stockImportPreviewData.parsedRecordsCount}</span> รายการ
              </p>
              {stockImportPreviewData.skippedNewIngredients?.length > 0 && (
                <div className="p-3 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl mb-3 text-[10px] md:text-[11px] leading-relaxed">
                  <p className="font-bold mb-1 tabular-nums">คำเตือน: ข้ามไป {stockImportPreviewData.skippedNewIngredients.length} รายการ</p>
                  <p>ไม่พบรายชื่อในระบบ กรุณาเพิ่มวัตถุดิบลงในระบบก่อนนำเข้าสต็อก (รายการที่ถูกข้าม: {stockImportPreviewData.skippedNewIngredients.slice(0, 3).join(', ')}{stockImportPreviewData.skippedNewIngredients.length > 3 ? '...' : ''})</p>
                </div>
              )}
              <p className="text-[10px] md:text-[11px] text-brand-muted leading-relaxed">
                ต้องการนำเข้าข้อมูลนี้เพื่ออัปเดตตารางหลักใช่หรือไม่?
              </p>
            </div>

            <div className="p-4 border-t border-brand-border-light flex justify-end items-center gap-2 bg-brand-surface-subtle">
              <button 
                type="button"
                onClick={() => setStockImportPreviewData(null)}
                className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-medium text-brand-muted hover:text-brand-dark bg-white border border-brand-border hover:bg-brand-canvas transition-colors cursor-pointer"
              >
                ปิด
              </button>
              <SaveButton
                label="บันทึก"
                isSaving={stockImportSave.isSaving}
                isDirty={true}
                justSaved={stockImportSave.justSaved}
                onClick={handleConfirmStockImport}
              />
            </div>
          </div>
        </div>
      )}

      {/* Import Preview Modal */}
      {importPreviewData && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl w-full max-w-6xl overflow-hidden shadow-2xl border border-brand-border animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
            <div className="p-4 sm:p-5 border-b border-brand-border-light flex justify-between items-center bg-brand-surface-subtle shrink-0">
              <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark flex items-center gap-2">
                <FileUp size={17} className="text-brand-accent-text" />
                ยืนยันการนำเข้าข้อมูลวัตถุดิบ
              </h2>
              <button 
                onClick={() => setImportPreviewData(null)}
                className="text-brand-muted hover:text-brand-dark transition-colors p-1.5 rounded-lg hover:bg-brand-tint cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            
            <div className="p-4 sm:p-5 overflow-y-auto flex-1">
              <p className="text-brand-muted mb-3 text-[10px] md:text-[11px] leading-relaxed">
                พบรายการวัตถุดิบทั้งหมด <span className="font-bold text-emerald-600 tabular-nums">{importPreviewData.length}</span> รายการ ตรวจสอบความถูกต้องและปรับแต่งข้อมูลก่อนยืนยันนำเข้า
              </p>
              
              <div className="border border-brand-border rounded-xl overflow-hidden bg-white shadow-inner">
                <div className="overflow-x-auto overscroll-x-none scrollbar-thin isolate">
                <table className="w-full text-left text-[9.5px] md:text-[10.5px] border-collapse min-w-[1100px]">
                  <thead className="bg-brand-dark text-white sticky top-0 z-10 shadow-sm text-[10px] md:text-[11px] font-semibold">
                    <tr className="divide-x divide-brand-accent-dark/70">
                      <th className="py-2.5 px-3 min-w-[200px] whitespace-nowrap">รายการสินค้า</th>
                      <th className="py-2.5 px-3 min-w-[120px] whitespace-nowrap">ยี่ห้อ</th>
                      <th className="py-2.5 px-3 min-w-[130px] whitespace-nowrap">หมวดหมู่</th>
                      <th className="py-2.5 px-3 min-w-[120px] whitespace-nowrap">ขนาด</th>
                      <th className="py-2.5 px-3 min-w-[100px] whitespace-nowrap">หน่วยนับ</th>
                      <th className="py-2.5 px-3 text-right min-w-[100px] whitespace-nowrap">คงเหลือขั้นต่ำ</th>
                      <th className="py-2.5 px-3 text-right min-w-[100px] whitespace-nowrap">สั่งซื้อขั้นต่ำ</th>
                      <th className="py-2.5 px-3 min-w-[160px] whitespace-nowrap">ผู้จัดจำหน่าย</th>
                      <th className="py-2.5 px-3 min-w-[100px] whitespace-nowrap">แผนก</th>
                      <th className="py-2.5 px-3 text-center min-w-[100px] sticky right-0 bg-brand-dark shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.2)] whitespace-nowrap">การจัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border-light text-[9px] md:text-[10px] text-brand-dark">
                    {importPreviewData.slice(0, 100).map((ing, idx) => (
                      <tr key={idx} className="hover:bg-brand-surface-alt transition-colors group">
                        <td className="py-2.5 px-3 font-medium text-[9.5px] md:text-[10.5px] truncate max-w-[250px]" title={ing.name}>
                          {ing.name}
                        </td>
                        <td className="py-2.5 px-3 text-[9.5px] md:text-[10.5px] text-brand-muted truncate max-w-[120px]" title={ing.brand || ''}>
                          {ing.brand || <span className="text-slate-300">-</span>}
                        </td>
                        <td className="py-2.5 px-3 text-[9.5px] md:text-[10.5px] text-brand-muted">
                          {ing.category}
                        </td>
                        <td className="py-2.5 px-3 text-[9.5px] md:text-[10.5px] text-brand-muted">
                          {ing.sizePerUnit}
                        </td>
                        <td className="py-2.5 px-3 font-medium">
                          {ing.unit}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium tabular-nums">
                          {ing.minStock}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium tabular-nums">
                          {ing.minOrder}
                        </td>
                        <td className="py-2.5 px-3 text-[9.5px] md:text-[10.5px] text-brand-muted truncate max-w-[180px]" title={ing.supplier || ''}>
                          {ing.supplier || <span className="text-slate-300">-</span>}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded-full text-[9px] md:text-[10px] font-semibold tracking-wide shadow-2xs border whitespace-nowrap shrink-0 ${
                            ing.department === 'Bar' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                            ing.department === 'Bakery' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                            ing.department === 'Kitchen' ? 'bg-purple-50 text-purple-700 border-purple-200' :
                            'bg-red-50 text-red-700 border-red-200'
                          }`}>
                            {ing.department}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center sticky right-0 bg-white group-hover:bg-brand-surface-alt shadow-[-4px_0_8px_-4px_rgba(0,0,0,0.1)] transition-colors">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => setEditingPreviewIngredientIdx(idx)}
                              className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] text-blue-600 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center"
                              title="แก้ไขรายละเอียด"
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              onClick={() => handleDeletePreviewItem(idx)}
                              className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] text-red-500 hover:bg-red-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center justify-center"
                              title="ลบรายการนี้"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
                {importPreviewData.length > 100 && (
                  <div className="p-3 text-center text-[10px] md:text-[11px] text-brand-muted bg-brand-surface-subtle border-t border-brand-border-light tabular-nums">
                    ... และอีก {importPreviewData.length - 100} รายการ (แสดงตัวอย่าง 100 รายการแรก)
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-brand-border-light flex justify-end items-center gap-2 bg-brand-surface-subtle shrink-0">
              <button 
                type="button"
                onClick={() => setImportPreviewData(null)}
                className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-medium text-brand-muted hover:text-brand-dark bg-white border border-brand-border hover:bg-brand-canvas transition-colors cursor-pointer"
              >
                ปิด
              </button>
              <SaveButton
                label="บันทึก"
                isSaving={ingredientImportSave.isSaving}
                isDirty={true}
                justSaved={ingredientImportSave.justSaved}
                onClick={handleConfirmImport}
              />
            </div>
          </div>
        </div>
      )}

      {editingPreviewIngredientIdx !== null && importPreviewData && (
        <IngredientForm
          initialData={importPreviewData[editingPreviewIngredientIdx]}
          defaultDepartment={importPreviewData[editingPreviewIngredientIdx].department as any}
          onSubmit={(updatedIng) => {
            setImportPreviewData(prev => {
              if (!prev) return null;
              const copy = [...prev];
              copy[editingPreviewIngredientIdx] = {
                ...updatedIng,
                id: importPreviewData[editingPreviewIngredientIdx].id // Preserve id
              };
              return copy;
            });
            setEditingPreviewIngredientIdx(null);
          }}
          onClose={() => setEditingPreviewIngredientIdx(null)}
        />
      )}

      {/* Import Error Modal */}
      {importError && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl border border-brand-border animate-in zoom-in-95 duration-200">
            <div className="p-5 sm:p-6 text-center">
              <div className="w-14 h-14 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto mb-3.5">
                <AlertCircle size={28} />
              </div>
              <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark mb-2">เกิดข้อผิดพลาด</h2>
              <p className="text-[10px] md:text-[11px] text-brand-muted leading-relaxed mb-5">{importError}</p>
              <button 
                onClick={() => setImportError(null)}
                className="w-full min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] font-semibold bg-brand-dark text-white hover:bg-brand-dark-hover text-[12px] md:text-[11px] transition-colors cursor-pointer"
              >
                ตกลง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Daily Sales Unsaved Changes Alert Modal */}
      {showDailySalesUnsavedPrompt && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[999] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-brand-border overflow-hidden">
            <div className="bg-brand-dark text-white p-4 flex items-center gap-2.5">
              <AlertCircle size={18} className="text-amber-400 shrink-0" />
              <h3 className="font-bold text-[14px] md:text-[15px]">มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก</h3>
            </div>
            <div className="p-5">
              <p className="text-[10px] md:text-[11px] text-brand-dark leading-relaxed mb-5">
                คุณมีการแก้ไขหรือเปลี่ยนแปลงข้อมูลในหน้า <strong>บันทึกยอดขายประจำวัน</strong> ที่ยังไม่ได้บันทึก คุณต้องการบันทึกข้อมูลก่อนเปลี่ยนหน้า หรือละทิ้งการเปลี่ยนแปลง (Discard)?
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDailySalesUnsavedPrompt(false);
                    setPendingNavTab(null);
                  }}
                  className="w-full sm:w-auto h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-medium text-brand-muted hover:text-brand-dark bg-white border border-brand-border hover:bg-brand-canvas transition-colors cursor-pointer text-center"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dailySalesHandlerRef.current?.handleDiscard();
                    setIsDailySalesDirty(false);
                    setShowDailySalesUnsavedPrompt(false);
                    const target = pendingNavTab;
                    setPendingNavTab(null);
                    executePendingNavigation(target);
                  }}
                  className="w-full sm:w-auto h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer text-center"
                >
                  ละทิ้งการเปลี่ยนแปลง (Discard)
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={unsavedPromptSave.isSaving}
                  isDirty={true}
                  justSaved={unsavedPromptSave.justSaved}
                  className="w-full sm:w-auto justify-center"
                  onClick={async () => {
                    await unsavedPromptSave.runSave(async () => {
                      if (dailySalesHandlerRef.current) {
                        await dailySalesHandlerRef.current.handleSave();
                      }
                    });
                    setIsDailySalesDirty(false);
                    setShowDailySalesUnsavedPrompt(false);
                    const target = pendingNavTab;
                    setPendingNavTab(null);
                    executePendingNavigation(target);
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Daily Bakery Unsaved Changes Alert Modal */}
      {showDailyBakeryUnsavedPrompt && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[999] flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-brand-border overflow-hidden">
            <div className="bg-brand-dark text-white p-4 flex items-center gap-2.5">
              <AlertCircle size={18} className="text-amber-400 shrink-0" />
              <h3 className="font-bold text-[14px] md:text-[15px]">มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก</h3>
            </div>
            <div className="p-5">
              <p className="text-[10px] md:text-[11px] text-brand-dark leading-relaxed mb-5">
                คุณมีการแก้ไขหรือเปลี่ยนแปลงข้อมูลในหน้า <strong>บันทึกจำนวนขนมประจำวัน</strong> ที่ยังไม่ได้บันทึก คุณต้องการบันทึกข้อมูลก่อนเปลี่ยนหน้า หรือละทิ้งการเปลี่ยนแปลง (Discard)?
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowDailyBakeryUnsavedPrompt(false);
                    setPendingNavTab(null);
                  }}
                  className="w-full sm:w-auto h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-medium text-brand-muted hover:text-brand-dark bg-white border border-brand-border hover:bg-brand-canvas transition-colors cursor-pointer text-center"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dailyBakeryHandlerRef.current?.handleDiscard();
                    setIsDailyBakeryDirty(false);
                    setShowDailyBakeryUnsavedPrompt(false);
                    const target = pendingNavTab;
                    setPendingNavTab(null);
                    executePendingNavigation(target);
                  }}
                  className="w-full sm:w-auto h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-semibold bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer text-center"
                >
                  ละทิ้งการเปลี่ยนแปลง (Discard)
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={unsavedPromptSave.isSaving}
                  isDirty={true}
                  justSaved={unsavedPromptSave.justSaved}
                  className="w-full sm:w-auto justify-center"
                  onClick={async () => {
                    await unsavedPromptSave.runSave(async () => {
                      if (dailyBakeryHandlerRef.current) {
                        await dailyBakeryHandlerRef.current.handleSave();
                      }
                    });
                    setIsDailyBakeryDirty(false);
                    setShowDailyBakeryUnsavedPrompt(false);
                    const target = pendingNavTab;
                    setPendingNavTab(null);
                    executePendingNavigation(target);
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Leave Request Modal / Screen for activeTab === 'leaveRequest' */}
      <LeaveRequestModal
        isOpen={activeTab === 'leaveRequest' && canAccessTab(user, 'leaveRequest', roleTemplates)}
        onClose={() => setActiveTab((canAccessTab(user, 'home', roleTemplates) ? 'home' : fallbackRoute) as any)}
        userName={user?.name || 'User'}
        userRole={user?.role || 'Staff'}
        userBranch={user?.branch || 'Rayong'}
      />

      {appToast && (
        <div
          className={cn(
            'fixed bottom-20 md:bottom-6 right-4 z-[200] max-w-sm rounded-xl border px-4 py-3 shadow-lg flex items-center gap-2.5 text-[12px] font-medium animate-in fade-in slide-in-from-bottom-2 duration-150',
            appToast.type === 'success'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-status-success'
              : 'bg-status-danger-bg border-status-danger-border text-status-danger'
          )}
        >
          {appToast.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0" />
          ) : (
            <AlertCircle size={16} className="shrink-0" />
          )}
          <span className="flex-1">{appToast.message}</span>
          <button
            type="button"
            onClick={() => setAppToast(null)}
            className="p-0.5 hover:opacity-70 cursor-pointer"
            aria-label="ปิดการแจ้งเตือน"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Bottom Navigation */}
      <BottomNav
        activeTab={activeTab}
        onNavigate={(tab) => handleTabNavigate(tab)}
        onLogout={handleLogout}
        user={user}
      />

    </div>
  );
}
