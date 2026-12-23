import type { DiscordFileAttachment, DiscordNotifyEventKey } from './discordNotify';

export interface TelegramNotifySettings {
  botToken: string;
  chatId: string;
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
}

export type TelegramNotifyEventKey = DiscordNotifyEventKey;

export interface TelegramDetectedChat {
  id: string;
  title: string;
  type: string;
  username?: string;
}

export const TELEGRAM_STORAGE_KEY = 'telegramNotifySettings';

export const DEFAULT_TELEGRAM_NOTIFY_SETTINGS: TelegramNotifySettings = {
  botToken: '',
  chatId: '',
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

export const normalizeTelegramSettings = (raw: any): TelegramNotifySettings => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const boolOr = (val: any, fallback = true): boolean =>
    typeof val === 'boolean' ? val : fallback;

  return {
    botToken: typeof src.botToken === 'string' ? src.botToken.trim() : '',
    chatId: typeof src.chatId === 'string' ? src.chatId.trim() : '',
    enabled: Boolean(src.enabled),
    notifyOnLeaveApproval: boolOr(src.notifyOnLeaveApproval),
    notifyOnLeaveRequest: boolOr(src.notifyOnLeaveRequest),
    notifyOnDailySales: boolOr(src.notifyOnDailySales),
    notifyOnDailyBakery: boolOr(src.notifyOnDailyBakery),
    notifyOnBarStock: boolOr(src.notifyOnBarStock),
    notifyOnBakeryStock: boolOr(src.notifyOnBakeryStock),
    notifyOnBarReceiving: boolOr(src.notifyOnBarReceiving),
    notifyOnBakeryReceiving: boolOr(src.notifyOnBakeryReceiving),
    notifyOnBarDailyCount: boolOr(src.notifyOnBarDailyCount),
    notifyOnBakeryDailyCount: boolOr(src.notifyOnBakeryDailyCount),
    notifyOnBarWaste: boolOr(src.notifyOnBarWaste),
    notifyOnBakeryWaste: boolOr(src.notifyOnBakeryWaste),
    notifyOnCoffeeWaste: boolOr(src.notifyOnCoffeeWaste),
    notifyOnMaintenance: boolOr(src.notifyOnMaintenance),
    notifyOnBarChecklist: boolOr(src.notifyOnBarChecklist),
    notifyOnBakeryChecklist: boolOr(src.notifyOnBakeryChecklist),
    notifyOnPurchasing: boolOr(src.notifyOnPurchasing),
    notifyOnOrderedItems: boolOr(src.notifyOnOrderedItems),
    notifyOnBakeryPlan: boolOr(src.notifyOnBakeryPlan),
    notifyOnRnD: boolOr(src.notifyOnRnD),
    notifyOnProdCalcIngredients: boolOr(src.notifyOnProdCalcIngredients),
    notifyOnProdCalcRecipes: boolOr(src.notifyOnProdCalcRecipes),
    notifyOnHelloCrennCheckin: boolOr(src.notifyOnHelloCrennCheckin),
    notifyOnHelloCrennGeofence: boolOr(src.notifyOnHelloCrennGeofence),
    notifyOnHelloCrennMissingAlert: boolOr(src.notifyOnHelloCrennMissingAlert),
    notifyOnHelloCrennCorrection: boolOr(src.notifyOnHelloCrennCorrection),
    notifyOnPaySnapRun: boolOr(src.notifyOnPaySnapRun),
    notifyOnPaySnapSettings: boolOr(src.notifyOnPaySnapSettings),
  };
};

const LEGACY_EVENT_FALLBACK_MAP: Record<string, TelegramNotifyEventKey> = {
  notifyOnStockSubmit: 'notifyOnBarStock',
  notifyOnReceiving: 'notifyOnBarReceiving',
  notifyOnChecklist: 'notifyOnBarChecklist',
  notifyOnWaste: 'notifyOnBarWaste',
  notifyOnLeave: 'notifyOnLeaveRequest',
  notifyOnProdCalc: 'notifyOnProdCalcRecipes',
};

export const isTelegramEventEnabled = (
  settings: TelegramNotifySettings,
  eventType?: string
): boolean => {
  if (!settings.enabled || !settings.botToken.trim() || !settings.chatId.trim()) {
    return false;
  }
  if (!eventType) return true;
  const key = (LEGACY_EVENT_FALLBACK_MAP[eventType] || eventType) as keyof TelegramNotifySettings;
  if (key in settings) {
    return Boolean(settings[key]);
  }
  return true;
};

export const getSavedTelegramSettings = (): TelegramNotifySettings | null => {
  if (typeof window === 'undefined') return null;
  try {
    const saved = localStorage.getItem(TELEGRAM_STORAGE_KEY);
    if (!saved) return null;
    return normalizeTelegramSettings(JSON.parse(saved));
  } catch {
    return null;
  }
};

/**
 * Escapes HTML special characters first, then converts common Discord
 * markdown (**bold** and `inline code`) into Telegram-safe HTML tags.
 */
export const formatTextForTelegramHtml = (raw: string): string => {
  const escaped = raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return escaped
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
};

const blobToBase64 = async (blob: Blob): Promise<string> => {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
};

export const sendTelegramNotification = async (
  message: string,
  eventType?:
    | TelegramNotifyEventKey
    | 'notifyOnStockSubmit'
    | 'notifyOnReceiving'
    | 'notifyOnChecklist'
    | 'notifyOnWaste'
    | 'notifyOnLeave'
    | 'notifyOnProdCalc',
  attachment?: DiscordFileAttachment
): Promise<{ success: boolean; error?: string }> => {
  try {
    const settings = getSavedTelegramSettings();
    if (!settings) {
      return { success: false, error: 'Telegram Notify settings not found' };
    }

    if (!settings.enabled || !settings.botToken.trim() || !settings.chatId.trim()) {
      return { success: false, error: 'Telegram Notify is disabled or Bot Token / Chat ID is empty' };
    }

    if (!isTelegramEventEnabled(settings, eventType)) {
      return { success: false, error: 'Notification type disabled' };
    }

    const payload: Record<string, string> = {
      botToken: settings.botToken.trim(),
      chatId: settings.chatId.trim(),
      text: formatTextForTelegramHtml(message),
      parseMode: 'HTML',
    };

    if (attachment?.blob) {
      payload.photoBase64 = await blobToBase64(attachment.blob);
      payload.mimeType = attachment.blob.type || 'image/jpeg';
      payload.filename = attachment.filename || 'attendance-selfie.jpg';
    }

    const response = await fetch('/api/telegram/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) {
      return {
        success: false,
        error: result?.error || `HTTP error! status: ${response.status}`,
      };
    }

    return { success: true };
  } catch (error: any) {
    console.warn('Failed to send Telegram notification:', error?.message || error);
    return { success: false, error: error?.message || 'Unknown error occurred' };
  }
};

export const sendTelegramTestMessage = async (
  botToken: string,
  chatId: string
): Promise<{ success: boolean; error?: string }> => {
  try {
    const response = await fetch('/api/telegram/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botToken: botToken.trim(),
        chatId: chatId.trim(),
        parseMode: 'HTML',
        text: formatTextForTelegramHtml(
          '🔔 **ทดสอบการเชื่อมต่อระบบ Telegram**\nจากแอปพลิเคชัน **CRENN Cafe Stock Management** สำเร็จแล้ว!'
        ),
      }),
    });

    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) {
      return {
        success: false,
        error: result?.error || `ส่งข้อความไม่สำเร็จ Status: ${response.status}`,
      };
    }
    return { success: true };
  } catch (error: any) {
    return {
      success: false,
      error: error?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์',
    };
  }
};

export const detectTelegramChats = async (
  botToken: string
): Promise<{ success: boolean; chats: TelegramDetectedChat[]; error?: string }> => {
  try {
    const response = await fetch('/api/telegram/detect-chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botToken: botToken.trim() }),
    });

    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) {
      return {
        success: false,
        chats: [],
        error: result?.error || `ค้นหาไม่สำเร็จ Status: ${response.status}`,
      };
    }

    return {
      success: true,
      chats: Array.isArray(result.chats) ? result.chats : [],
    };
  } catch (error: any) {
    return {
      success: false,
      chats: [],
      error: error?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์',
    };
  }
};
