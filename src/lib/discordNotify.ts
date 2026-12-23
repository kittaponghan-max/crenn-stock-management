import { sendTelegramNotification } from './telegramNotify';

export interface DiscordNotifySettings {
  webhookUrl: string;
  enabled: boolean;
  // 1. หน้าหลัก (Home)
  notifyOnLeaveApproval: boolean;
  notifyOnLeaveRequest: boolean;
  // 2. Daily Rec.
  notifyOnDailySales: boolean;
  notifyOnDailyBakery: boolean;
  // 3. สต็อก (Stock)
  notifyOnBarStock: boolean;
  notifyOnBakeryStock: boolean;
  // 4. รายงาน (Reports)
  notifyOnBarReceiving: boolean;
  notifyOnBakeryReceiving: boolean;
  notifyOnBarDailyCount: boolean;
  notifyOnBakeryDailyCount: boolean;
  notifyOnBarWaste: boolean;
  notifyOnBakeryWaste: boolean;
  notifyOnCoffeeWaste: boolean;
  notifyOnMaintenance: boolean;
  // 5. Check-in
  notifyOnBarChecklist: boolean;
  notifyOnBakeryChecklist: boolean;
  // 6. Purchasing
  notifyOnPurchasing: boolean;
  notifyOnOrderedItems: boolean;
  // 7. Bakery
  notifyOnBakeryPlan: boolean;
  // Sub-app: SOP (R&D & Standard Operating Procedure)
  notifyOnRnD: boolean;
  // 9. Sub-app: ProdCalc
  notifyOnProdCalcIngredients: boolean;
  notifyOnProdCalcRecipes: boolean;
  // 10. Sub-app: Hello, Crenn
  notifyOnHelloCrennCheckin: boolean;
  notifyOnHelloCrennGeofence: boolean;
  notifyOnHelloCrennMissingAlert: boolean;
  notifyOnHelloCrennCorrection: boolean;
  // 13. Sub-app: PaySnap (คำนวณเงินเดือน)
  notifyOnPaySnapRun: boolean;
  notifyOnPaySnapSettings: boolean;
  // Legacy keys kept optional for seamless migration of previously saved configs
  notifyOnWaste?: boolean;
  notifyOnStockSubmit?: boolean;
  notifyOnChecklist?: boolean;
  notifyOnReceiving?: boolean;
  notifyOnLeave?: boolean;
  notifyOnProdCalc?: boolean;
}

export type DiscordNotifyEventKey = keyof Omit<
  DiscordNotifySettings,
  | 'webhookUrl'
  | 'enabled'
  | 'notifyOnWaste'
  | 'notifyOnStockSubmit'
  | 'notifyOnChecklist'
  | 'notifyOnReceiving'
  | 'notifyOnLeave'
  | 'notifyOnProdCalc'
>;

export const DEFAULT_DISCORD_NOTIFY_SETTINGS: DiscordNotifySettings = {
  webhookUrl: '',
  enabled: false,
  notifyOnLeaveApproval: true,
  notifyOnLeaveRequest: true,
  notifyOnDailySales: true,
  notifyOnDailyBakery: true,
  notifyOnBarStock: true,
  notifyOnBakeryStock: true,
  notifyOnBarReceiving: true,
  notifyOnBakeryReceiving: true,
  notifyOnBarDailyCount: true,
  notifyOnBakeryDailyCount: true,
  notifyOnBarWaste: true,
  notifyOnBakeryWaste: true,
  notifyOnCoffeeWaste: true,
  notifyOnMaintenance: true,
  notifyOnBarChecklist: true,
  notifyOnBakeryChecklist: true,
  notifyOnPurchasing: true,
  notifyOnOrderedItems: true,
  notifyOnBakeryPlan: true,
  notifyOnRnD: true,
  notifyOnProdCalcIngredients: true,
  notifyOnProdCalcRecipes: true,
  notifyOnHelloCrennCheckin: true,
  notifyOnHelloCrennGeofence: true,
  notifyOnHelloCrennMissingAlert: true,
  notifyOnHelloCrennCorrection: true,
  notifyOnPaySnapRun: true,
  notifyOnPaySnapSettings: true,
};

/**
 * Merges saved Discord settings (localStorage / Supabase) with defaults,
 * gracefully inheriting legacy grouped flags if split keys were not yet saved.
 */
export const normalizeDiscordSettings = (raw: any): DiscordNotifySettings => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const boolOr = (val: any, legacyVal: any, fallback = true): boolean => {
    if (typeof val === 'boolean') return val;
    if (typeof legacyVal === 'boolean') return legacyVal;
    return fallback;
  };

  return {
    webhookUrl: typeof src.webhookUrl === 'string' ? src.webhookUrl : '',
    enabled: Boolean(src.enabled),
    notifyOnLeaveApproval: boolOr(src.notifyOnLeaveApproval, src.notifyOnLeave),
    notifyOnLeaveRequest: boolOr(src.notifyOnLeaveRequest, src.notifyOnLeave),
    notifyOnDailySales: boolOr(src.notifyOnDailySales, undefined),
    notifyOnDailyBakery: boolOr(src.notifyOnDailyBakery, undefined),
    notifyOnBarStock: boolOr(src.notifyOnBarStock, src.notifyOnStockSubmit),
    notifyOnBakeryStock: boolOr(src.notifyOnBakeryStock, src.notifyOnStockSubmit),
    notifyOnBarReceiving: boolOr(src.notifyOnBarReceiving, src.notifyOnReceiving),
    notifyOnBakeryReceiving: boolOr(src.notifyOnBakeryReceiving, src.notifyOnReceiving),
    notifyOnBarDailyCount: boolOr(src.notifyOnBarDailyCount, src.notifyOnStockSubmit),
    notifyOnBakeryDailyCount: boolOr(src.notifyOnBakeryDailyCount, src.notifyOnStockSubmit),
    notifyOnBarWaste: boolOr(src.notifyOnBarWaste, src.notifyOnWaste),
    notifyOnBakeryWaste: boolOr(src.notifyOnBakeryWaste, src.notifyOnWaste),
    notifyOnCoffeeWaste: boolOr(src.notifyOnCoffeeWaste, src.notifyOnWaste),
    notifyOnMaintenance: boolOr(src.notifyOnMaintenance, undefined),
    notifyOnBarChecklist: boolOr(src.notifyOnBarChecklist, src.notifyOnChecklist),
    notifyOnBakeryChecklist: boolOr(src.notifyOnBakeryChecklist, src.notifyOnChecklist),
    notifyOnPurchasing: boolOr(src.notifyOnPurchasing, undefined),
    notifyOnOrderedItems: boolOr(src.notifyOnOrderedItems, src.notifyOnPurchasing),
    notifyOnBakeryPlan: boolOr(src.notifyOnBakeryPlan, undefined),
    notifyOnRnD: boolOr(src.notifyOnRnD, undefined),
    notifyOnProdCalcIngredients: boolOr(src.notifyOnProdCalcIngredients, src.notifyOnProdCalc),
    notifyOnProdCalcRecipes: boolOr(src.notifyOnProdCalcRecipes, src.notifyOnProdCalc),
    notifyOnHelloCrennCheckin: boolOr(src.notifyOnHelloCrennCheckin, undefined),
    notifyOnHelloCrennGeofence: boolOr(src.notifyOnHelloCrennGeofence, undefined),
    notifyOnHelloCrennMissingAlert: boolOr(src.notifyOnHelloCrennMissingAlert, src.notifyOnHelloCrennCheckin),
    notifyOnHelloCrennCorrection: boolOr(src.notifyOnHelloCrennCorrection, src.notifyOnHelloCrennCheckin),
    notifyOnPaySnapRun: boolOr(src.notifyOnPaySnapRun, undefined),
    notifyOnPaySnapSettings: boolOr(src.notifyOnPaySnapSettings, undefined),
  };
};

export interface DiscordFileAttachment {
  blob: Blob;
  filename?: string;
}

export interface NotificationEventGroupItem {
  id: DiscordNotifyEventKey;
  title: string;
  desc: string;
}

export interface NotificationEventGroup {
  groupTitle: string;
  isSubApp: boolean;
  items: NotificationEventGroupItem[];
}

export const NOTIFICATION_EVENT_GROUPS: NotificationEventGroup[] = [
  {
    groupTitle: '2. Daily Rec.',
    isSubApp: false,
    items: [
      { id: 'notifyOnDailySales', title: '💰 บันทึกยอดขายประจำวัน (Daily Sales)', desc: 'ส่งสรุปรายงานเมื่อมีการบันทึกหรือแก้ไขยอดขายประจำวัน' },
      { id: 'notifyOnDailyBakery', title: '🧁 บันทึกจำนวนขนมประจำวัน (Daily Bakery)', desc: 'ส่งสรุปยอดส่ง หน้าร้าน ในสต็อก และยอดขายขนมประจำวัน' },
    ],
  },
  {
    groupTitle: '3. สต็อก (Stock)',
    isSubApp: false,
    items: [
      { id: 'notifyOnBarStock', title: '📦 สรุป Stock บาร์ (Bar Stock)', desc: 'ส่งแจ้งเตือนเมื่อกดบันทึกข้อมูลตารางสต็อกวัตถุดิบฝั่งบาร์' },
      { id: 'notifyOnBakeryStock', title: '🍳 สรุป Stock ครัว (Kitchen/Bakery Stock)', desc: 'ส่งแจ้งเตือนเมื่อกดบันทึกข้อมูลตารางสต็อกวัตถุดิบฝั่งครัวเบเกอรี่' },
    ],
  },
  {
    groupTitle: '4. รายงาน (Reports)',
    isSubApp: false,
    items: [
      { id: 'notifyOnBarReceiving', title: '📦 รายงานตรวจรับวัตถุดิบ (บาร์)', desc: 'ส่งความเคลื่อนไหวเมื่อมีการตรวจรับวัตถุดิบนำเข้าฝั่งบาร์' },
      { id: 'notifyOnBakeryReceiving', title: '📦 รายงานตรวจรับวัตถุดิบ (ครัว)', desc: 'ส่งความเคลื่อนไหวเมื่อมีการตรวจรับวัตถุดิบนำเข้าฝั่งครัว' },
      { id: 'notifyOnBarDailyCount', title: '📋 รายงานตรวจนับสต็อก (บาร์)', desc: 'ส่งสรุปยอดตรวจนับสต็อกประจำวันของฝั่งบาร์' },
      { id: 'notifyOnBakeryDailyCount', title: '📋 รายงานตรวจนับสต็อก (ครัว)', desc: 'ส่งสรุปยอดตรวจนับสต็อกประจำวันของฝั่งครัว' },
      { id: 'notifyOnBarWaste', title: '🗑️ รายงาน Waste/ของเสีย (บาร์)', desc: 'ส่งรายงานขยะและวัตถุดิบเสียที่บันทึกจากฝ่ายบาร์' },
      { id: 'notifyOnBakeryWaste', title: '🗑️ รายงาน Waste/ของเสีย (ครัว)', desc: 'ส่งรายงานขยะและวัตถุดิบเสียที่บันทึกจากฝ่ายครัวเบเกอรี่' },
      { id: 'notifyOnCoffeeWaste', title: '☕ รายงาน Waste เมล็ดกาแฟ', desc: 'ส่งสรุปปริมาณเมล็ดกาแฟที่สูญเสียจากรายงานชั่งน้ำหนัก/Dial-in' },
      { id: 'notifyOnMaintenance', title: '🔧 รายงานบำรุงรักษาเครื่องมือ (Maintenance)', desc: 'ส่งแจ้งเตือนเมื่อมีการบันทึกหรืออัปเดตงานซ่อมบำรุงเครื่องมือและอุปกรณ์' },
    ],
  },
  {
    groupTitle: '5. Check-in',
    isSubApp: false,
    items: [
      { id: 'notifyOnBarChecklist', title: '✅ Check-in & Check-out (บาร์)', desc: 'ส่งรายงานผลการทำเช็คลิสต์เตรียมความพร้อมเปิด-ปิดร้านฝั่งบาร์' },
      { id: 'notifyOnBakeryChecklist', title: '✅ Check-in & Check-out (ครัว)', desc: 'ส่งรายงานผลการทำเช็คลิสต์เตรียมความพร้อมเปิด-ปิดร้านฝั่งครัว' },
    ],
  },
  {
    groupTitle: '6. Purchasing',
    isSubApp: false,
    items: [
      { id: 'notifyOnPurchasing', title: '🛒 รายการวัตถุดิบที่ต้องสั่งซื้อ (Purchasing)', desc: 'ส่งแจ้งเตือนเมื่อมีการบันทึกคำสั่งซื้อวัตถุดิบถึงผู้จัดจำหน่าย' },
      { id: 'notifyOnOrderedItems', title: '✅ รายการวัตถุดิบที่สั่งซื้อแล้ว (Ordered Items)', desc: 'ส่งแจ้งเตือนเมื่อมีการแก้ไขหรือลบรายการคำสั่งซื้อที่สั่งไปแล้ว' },
    ],
  },
  {
    groupTitle: '7. Bakery',
    isSubApp: false,
    items: [
      { id: 'notifyOnBakeryPlan', title: '🧁 แผนงาน Bakery (Bakery Plan)', desc: 'ส่งสรุปการวางแผนเป้าหมายสัปดาห์ใหม่และยอดขายจริงท้ายสัปดาห์' },
    ],
  },
  {
    groupTitle: '9. Sub-app: ProdCalc (คำนวณต้นทุนการผลิต)',
    isSubApp: true,
    items: [
      { id: 'notifyOnProdCalcIngredients', title: '🧪 วัตถุดิบ & Yield (Ingredient Pricing)', desc: 'ProdCalc → แจ้งเตือนเมื่อกดบันทึกราคาแหล่งจัดซื้อหรือปรับปรุง Yield วัตถุดิบ' },
      { id: 'notifyOnProdCalcRecipes', title: '📖 สูตรอาหาร / สินค้า (Recipes & Costing)', desc: 'ProdCalc → แจ้งเตือนเมื่อสร้างหรืออัปเดตสูตรอาหาร ต้นทุนต่อชิ้น และราคาขาย' },
    ],
  },
  {
    groupTitle: '10. Sub-app: Hello, Crenn (GPS ลงเวลาเข้า-ออกงาน)',
    isSubApp: true,
    items: [
      { id: 'notifyOnHelloCrennCheckin', title: '📍 สแกนเวลาเข้า-ออกงาน (Auto/Manual GPS Check-in)', desc: 'Hello, Crenn → แจ้งเตือนเมื่อพนักงานสแกนเข้างานหรือออกงานด้วยพิกัด GPS' },
      { id: 'notifyOnHelloCrennGeofence', title: '🛰️ ตั้งค่าพิกัดสาขาและกะงาน (Branch Geofence)', desc: 'Hello, Crenn → แจ้งเตือนเมื่อผู้ดูแลอัปเดตพิกัด GPS ร้าน รัศมี หรือเวลากะงาน' },
      { id: 'notifyOnHelloCrennMissingAlert', title: '⏰ แจ้งเตือนลืมสแกนเวลา & ความปลอดภัยอุปกรณ์', desc: 'Hello, Crenn → แจ้งเตือนอัตโนมัติเมื่อเลยเวลาเข้า-ออกงานแล้วยังไม่สแกน หรือพบการใช้เครื่องเดียวกันสแกนแทนกัน' },
      { id: 'notifyOnHelloCrennCorrection', title: '📝 คำขอแก้เวลาย้อนหลัง & เปลี่ยนอุปกรณ์ (Correction & Device)', desc: 'Hello, Crenn → แจ้งเตือนเมื่อพนักงานขอแก้เวลาหรือขอเปลี่ยนเครื่อง และเมื่อผู้ดูแลอนุมัติ/ปฏิเสธคำขอ' },
    ],
  },
  {
    groupTitle: '11. Sub-app: Leave Portal (ระบบบริหารจัดการการลา)',
    isSubApp: true,
    items: [
      { id: 'notifyOnLeaveApproval', title: '📊 Leave Dashboard (ภาพรวมและอนุมัติการลา)', desc: 'Leave Portal → ส่งแจ้งเตือนเมื่อผู้จัดการหรือแอดมิน อนุมัติ / ไม่อนุมัติคำขอลาหยุดพนักงาน' },
      { id: 'notifyOnLeaveRequest', title: '👤 Personnel Leave (ยื่นคำขอลาหยุดส่วนตัว)', desc: 'Leave Portal → ส่งแจ้งเตือนเมื่อพนักงานส่งคำขอลาหยุดใหม่เข้าระบบ' },
    ],
  },
  {
    groupTitle: '12. Sub-app: SOP (คู่มือมาตรฐานและพัฒนาเมนู)',
    isSubApp: true,
    items: [
      { id: 'notifyOnRnD', title: '🧪 R&D Report (การเทสสูตรและเมนูใหม่)', desc: 'SOP → แชร์สูตรพัฒนา รสชาติ การประเมิน และแผนจำหน่ายเมนู R&D' },
    ],
  },
  {
    groupTitle: '13. Sub-app: PaySnap (คำนวณเงินเดือน)',
    isSubApp: true,
    items: [
      { id: 'notifyOnPaySnapRun', title: '🔒 ล็อกรอบจ่าย & ยืนยันจ่ายเงินเดือน (Payroll Run)', desc: 'PaySnap → แจ้งเตือนเมื่อล็อกรอบคำนวณเงินเดือนหรือบันทึกสถานะจ่ายเงินเดือนเรียบร้อย' },
      { id: 'notifyOnPaySnapSettings', title: '⚙️ กฎการหัก & ฐานเงินเดือน (Rules & Rates)', desc: 'PaySnap → แจ้งเตือนเมื่อผู้ดูแลอัปเดตกฎการหักมาสาย/ขาด/ลา รอบตัดเงินเดือน หรือฐานเงินเดือนพนักงาน' },
    ],
  },
];

export const sendDiscordNotification = async (
  message: string,
  eventType?:
    | DiscordNotifyEventKey
    | 'notifyOnStockSubmit'
    | 'notifyOnReceiving'
    | 'notifyOnChecklist'
    | 'notifyOnWaste'
    | 'notifyOnLeave'
    | 'notifyOnProdCalc',
  attachment?: DiscordFileAttachment
) => {
  // Dispatch independently to Telegram Bot if configured & enabled for this event
  const telegramDispatch = sendTelegramNotification(message, eventType, attachment).catch((err) => {
    console.warn('Telegram notification dispatch error:', err);
    return { success: false, error: 'Telegram dispatch failed' };
  });

  try {
    const saved = localStorage.getItem('discordNotifySettings');
    if (!saved) {
      await telegramDispatch;
      return { success: false, error: 'Discord Notify settings not found' };
    }

    const parsed = JSON.parse(saved);
    const settings = normalizeDiscordSettings(parsed);

    if (!settings.enabled || !settings.webhookUrl.trim()) {
      await telegramDispatch;
      return { success: false, error: 'Discord Notify is disabled or Webhook URL is empty' };
    }

    if (eventType) {
      const normalizedKey = eventType as keyof DiscordNotifySettings;
      if (normalizedKey in settings && !settings[normalizedKey]) {
        await telegramDispatch;
        return { success: false, error: 'Notification type disabled' };
      }
    }

    let response: Response;
    if (attachment?.blob) {
      const formData = new FormData();
      formData.append('payload_json', JSON.stringify({ content: message }));
      formData.append(
        'files[0]',
        attachment.blob,
        attachment.filename || 'attendance-selfie.jpg'
      );
      response = await fetch(settings.webhookUrl, {
        method: 'POST',
        body: formData,
      });
    } else {
      response = await fetch(settings.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          content: message,
        }),
      });
    }

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    await telegramDispatch;
    return { success: true };
  } catch (error: any) {
    await telegramDispatch;
    console.error('Failed to send Discord notification:', error);
    return { success: false, error: error.message || 'Unknown error occurred' };
  }
};


