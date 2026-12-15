import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import dns from "dns";

// Fix Node localhost DNS resolution
dns.setDefaultResultOrder("ipv4first");

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true, limit: '12mb' }));

  const TELEGRAM_API_ORIGIN = 'https://api.telegram.org';
  const BOT_TOKEN_REGEX = /^\d{5,20}:[A-Za-z0-9_-]{20,120}$/;
  const CHAT_ID_REGEX = /^-?\d{4,20}$|^@[A-Za-z0-9_]{5,64}$/;
  const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

  const splitTelegramChunks = (text: string, maxLen = 4000): string[] => {
    if (text.length <= maxLen) return [text];
    const chunks: string[] = [];
    let current = '';
    for (const line of text.split('\n')) {
      if (line.length > maxLen) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        for (let i = 0; i < line.length; i += maxLen) {
          chunks.push(line.slice(i, i + maxLen));
        }
        continue;
      }
      const next = current ? `${current}\n${line}` : line;
      if (next.length > maxLen) {
        chunks.push(current);
        current = line;
      } else {
        current = next;
      }
    }
    if (current) chunks.push(current);
    return chunks.length > 0 ? chunks : [''];
  };

  const fetchTelegramWithTimeout = async (url: string, init: RequestInit, timeoutMs = 15000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      const data = await response.json().catch(() => null);
      return { response, data };
    } finally {
      clearTimeout(timer);
    }
  };

  // Authoritative server clock endpoint for Hello, Crenn attendance time synchronization
  app.get('/api/time', (_req: express.Request, res: express.Response) => {
    const now = Date.now();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      epochMs: now,
      nowIso: new Date(now).toISOString(),
      source: 'server',
    });
  });

  // Server-side Telegram Bot API proxy (avoids browser CORS & enforces strict host allowlist)
  app.post('/api/telegram/send', async (req: express.Request, res: express.Response) => {
    try {
      const rawToken = typeof req.body?.botToken === 'string' ? req.body.botToken.trim() : '';
      const rawChatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
      const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
      const parseMode = req.body?.parseMode === 'HTML' ? 'HTML' : undefined;
      const rawPhotoBase64 = typeof req.body?.photoBase64 === 'string' ? req.body.photoBase64.trim() : '';
      const rawMimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : 'image/jpeg';
      const rawFilename = typeof req.body?.filename === 'string' ? req.body.filename : 'attachment.jpg';

      if (!BOT_TOKEN_REGEX.test(rawToken)) {
        res.status(400).json({ ok: false, error: 'รูปแบบ Bot Token ไม่ถูกต้อง' });
        return;
      }
      if (!CHAT_ID_REGEX.test(rawChatId)) {
        res.status(400).json({ ok: false, error: 'รูปแบบ Chat ID ไม่ถูกต้อง (เช่น -1001234567890 หรือ 123456789)' });
        return;
      }
      if (!rawText.trim() && !rawPhotoBase64) {
        res.status(400).json({ ok: false, error: 'ข้อความแจ้งเตือนต้องไม่ว่างเปล่า' });
        return;
      }

      const safeSendMessage = async (msgText: string, mode?: 'HTML') => {
        const chunks = splitTelegramChunks(msgText, 4000);
        for (const chunk of chunks) {
          const { response, data } = await fetchTelegramWithTimeout(
            `${TELEGRAM_API_ORIGIN}/bot${rawToken}/sendMessage`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: rawChatId,
                text: chunk,
                ...(mode ? { parse_mode: mode } : {}),
                disable_web_page_preview: true,
              }),
            }
          );
          if (!response.ok || !data?.ok) {
            return {
              ok: false as const,
              status: response.status,
              error: typeof data?.description === 'string' ? data.description : `Telegram HTTP ${response.status}`,
            };
          }
        }
        return { ok: true as const };
      };

      if (rawPhotoBase64) {
        const base64Body = rawPhotoBase64.replace(/^data:[^;]+;base64,/, '');
        const photoBuffer = Buffer.from(base64Body, 'base64');
        if (photoBuffer.length === 0 || photoBuffer.length > MAX_PHOTO_BYTES) {
          res.status(400).json({ ok: false, error: 'ไฟล์รูปภาพแนบไม่ถูกต้องหรือมีขนาดใหญ่เกิน 8 MB' });
          return;
        }
        const safeMime = ALLOWED_IMAGE_MIME_TYPES.has(rawMimeType) ? rawMimeType : 'image/jpeg';
        const safeName = path.basename(rawFilename).replace(/[^A-Za-z0-9._-]/g, '_') || 'attachment.jpg';

        const trimmedText = rawText.trim();
        const canUseCaption = trimmedText.length > 0 && trimmedText.length <= 1000;

        if (trimmedText && !canUseCaption) {
          const textResult = await safeSendMessage(trimmedText, parseMode);
          if (!textResult.ok) {
            res.status(400).json({ ok: false, error: textResult.error });
            return;
          }
        }

        const formData = new FormData();
        formData.append('chat_id', rawChatId);
        if (canUseCaption) {
          formData.append('caption', trimmedText);
          if (parseMode) {
            formData.append('parse_mode', parseMode);
          }
        }
        const photoBlob = new Blob([photoBuffer], { type: safeMime });
        formData.append('photo', photoBlob, safeName);

        const { response, data } = await fetchTelegramWithTimeout(
          `${TELEGRAM_API_ORIGIN}/bot${rawToken}/sendPhoto`,
          {
            method: 'POST',
            body: formData,
          }
        );

        if (!response.ok || !data?.ok) {
          res.status(400).json({
            ok: false,
            error: typeof data?.description === 'string' ? data.description : `Telegram HTTP ${response.status}`,
          });
          return;
        }

        res.json({ ok: true });
        return;
      }

      const msgResult = await safeSendMessage(rawText.trim(), parseMode);
      if (!msgResult.ok) {
        res.status(400).json({ ok: false, error: msgResult.error });
        return;
      }

      res.json({ ok: true });
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      console.error('Telegram proxy send failed:', err?.message || 'Unknown error');
      res.status(502).json({
        ok: false,
        error: isAbort ? 'หมดเวลาเชื่อมต่อ Telegram API' : 'ไม่สามารถเชื่อมต่อ Telegram API ได้ในขณะนี้',
      });
    }
  });

  app.post('/api/telegram/detect-chats', async (req: express.Request, res: express.Response) => {
    try {
      const rawToken = typeof req.body?.botToken === 'string' ? req.body.botToken.trim() : '';
      if (!BOT_TOKEN_REGEX.test(rawToken)) {
        res.status(400).json({ ok: false, error: 'รูปแบบ Bot Token ไม่ถูกต้อง' });
        return;
      }

      const allowedUpdates = encodeURIComponent(JSON.stringify(['message', 'edited_message', 'channel_post', 'my_chat_member']));
      const { response, data } = await fetchTelegramWithTimeout(
        `${TELEGRAM_API_ORIGIN}/bot${rawToken}/getUpdates?limit=50&allowed_updates=${allowedUpdates}`,
        { method: 'GET' }
      );

      if (!response.ok || !data?.ok) {
        const desc = typeof data?.description === 'string' ? data.description : `Telegram HTTP ${response.status}`;
        const friendlyError =
          response.status === 409
            ? 'Bot นี้เปิด Webhook ไว้จึงดึงรายการอัตโนมัติไม่ได้ กรุณากรอก Chat ID ด้วยตนเอง'
            : desc;
        res.status(400).json({ ok: false, error: friendlyError });
        return;
      }

      const chatMap = new Map<string, { id: string; title: string; type: string; username?: string }>();
      const updates = Array.isArray(data.result) ? data.result : [];
      for (const upd of updates) {
        const candidates = [
          upd?.message?.chat,
          upd?.edited_message?.chat,
          upd?.channel_post?.chat,
          upd?.my_chat_member?.chat,
        ];
        for (const chat of candidates) {
          if (!chat || chat.id === undefined || chat.id === null) continue;
          const idStr = String(chat.id);
          if (!chatMap.has(idStr)) {
            const fallbackName = [chat.first_name, chat.last_name].filter(Boolean).join(' ').trim();
            const title = String(chat.title || fallbackName || chat.username || idStr);
            chatMap.set(idStr, {
              id: idStr,
              title,
              type: String(chat.type || 'unknown'),
              ...(chat.username ? { username: String(chat.username) } : {}),
            });
          }
        }
      }

      res.json({ ok: true, chats: Array.from(chatMap.values()) });
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      console.error('Telegram proxy detect-chats failed:', err?.message || 'Unknown error');
      res.status(502).json({
        ok: false,
        error: isAbort ? 'หมดเวลาเชื่อมต่อ Telegram API' : 'ไม่สามารถเชื่อมต่อ Telegram API ได้ในขณะนี้',
      });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req: express.Request, res: express.Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
