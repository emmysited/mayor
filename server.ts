import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI, Type } from '@google/genai';
import { dispatchToSocialChannels } from './server/socialDispatch.ts';

const PORT = Number(process.env.PORT) || 3000;
const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_CHANNEL_ID = process.env.TELEGRAM_CHANNEL_ID || '';

const supabaseAdmin =
  SUPABASE_URL && SUPABASE_SERVICE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      })
    : null;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB max
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_IMAGE_TYPES.has(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Please choose a valid photo (JPEG, PNG, WebP, or GIF).'));
    }
  },
});

interface AuthenticatedRequest extends Request {
  staffUserId?: string;
  staffEmail?: string;
}

async function requireStaffAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!supabaseAdmin) {
    res.status(503).json({ error: 'Authentication service is not configured on the server.' });
    return;
  }

  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match?.[1]?.trim();

  if (!token) {
    res.status(401).json({ error: 'Please sign in as staff to continue.' });
    return;
  }

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user) {
      res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
      return;
    }
    req.staffUserId = data.user.id;
    req.staffEmail = data.user.email || undefined;
    next();
  } catch {
    res.status(401).json({ error: 'Could not verify staff sign-in.' });
  }
}

function inferImageMimeType(filePath: string, fallback?: string | null): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (fallback && fallback.startsWith('image/')) return fallback;
  return 'image/jpeg';
}

function formatGeminiError(
  err: unknown,
  fallbackMessage: string,
): { status: number; message: string } {
  const errObj = err as { status?: number; message?: string };
  const raw = errObj?.message || '';
  const status = errObj?.status;

  if (
    status === 403 ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('free tier is not available') ||
    raw.includes('API_KEY_INVALID') ||
    status === 400
  ) {
    return {
      status: 403,
      message:
        'AI captions require a billing-enabled Gemini API key for this project. Check your key in Settings > Secrets, or write your captions manually below.',
    };
  }

  if (status === 429 || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Gemini API quota exceeded. Please wait a moment or check your billing quota in Settings > Secrets.',
    };
  }

  return { status: 502, message: fallbackMessage };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Allowlisted CORS so a separately hosted frontend (e.g. https://emmysited.github.io/mayor/)
  // can call the Node backend with Bearer tokens without using a wildcard origin.
  const allowedOrigins = new Set<string>([
    'https://emmysited.github.io',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  if (process.env.APP_URL) {
    try {
      allowedOrigins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  if (process.env.CORS_ORIGIN) {
    for (const entry of process.env.CORS_ORIGIN.split(',')) {
      const trimmed = entry.trim();
      if (trimmed) allowedOrigins.add(trimmed);
    }
  }

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Public Supabase client configuration (URL + public anon key only; never exposes service or Telegram secrets)
  app.get('/api/config', (_req: Request, res: Response) => {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      res.status(503).json({ error: 'Supabase client configuration is missing on the server.' });
      return;
    }
    res.json({
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: SUPABASE_ANON_KEY,
    });
  });

  // Generate platform captions from an uploaded photo and optional note
  app.post(
    '/api/captions',
    requireStaffAuth,
    upload.single('photo'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'AI caption service is not configured.' });
        return;
      }

      try {
        let base64Data = '';
        let mimeType = 'image/jpeg';
        const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 400) : '';

        if (req.file) {
          base64Data = req.file.buffer.toString('base64');
          mimeType = req.file.mimetype === 'image/jpg' ? 'image/jpeg' : req.file.mimetype;
        } else if (typeof req.body?.imageBase64 === 'string' && req.body.imageBase64.length > 0) {
          const raw = req.body.imageBase64;
          const dataUrlMatch = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (dataUrlMatch) {
            mimeType = dataUrlMatch[1];
            base64Data = dataUrlMatch[2];
          } else {
            base64Data = raw;
            mimeType =
              typeof req.body.mimeType === 'string' && ALLOWED_IMAGE_TYPES.has(req.body.mimeType)
                ? req.body.mimeType
                : 'image/jpeg';
          }
        }

        if (!base64Data) {
          res.status(400).json({ error: 'Please attach a photo first.' });
          return;
        }

        const promptText = [
          "You write official social media posts for a mayor's office.",
          'Look closely at the photo and return JSON with captions for facebook, instagram, tiktok, and x.',
          'Requirements:',
          '- facebook: 2 to 3 warm, clear sentences.',
          '- instagram: 2 sentences plus 4 relevant hashtags.',
          '- tiktok: one punchy line plus 3 relevant hashtags.',
          '- x: strictly under 240 characters.',
          'Strict accuracy rule: Describe ONLY what is clearly visible in the photo. Never invent names, numbers, dates, locations, or quotes.',
          note ? `Optional staff context note (only use facts stated here or visible in photo): ${note}` : '',
        ]
          .filter(Boolean)
          .join('\n');

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              },
              {
                text: promptText,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                facebook: {
                  type: Type.STRING,
                  description: '2-3 warm sentences for Facebook.',
                },
                instagram: {
                  type: Type.STRING,
                  description: '2 sentences plus 4 hashtags for Instagram.',
                },
                tiktok: {
                  type: Type.STRING,
                  description: 'One punchy line plus 3 hashtags for TikTok.',
                },
                x: {
                  type: Type.STRING,
                  description: 'Concise post under 240 characters for X.',
                },
              },
              required: ['facebook', 'instagram', 'tiktok', 'x'],
            },
          },
        });

        const rawJson = (response.text ?? '').trim();
        const parsed = JSON.parse(rawJson) as {
          facebook?: string;
          instagram?: string;
          tiktok?: string;
          x?: string;
        };

        const facebook = (parsed.facebook || '').trim();
        const instagram = (parsed.instagram || '').trim();
        const tiktok = (parsed.tiktok || '').trim();
        let x = (parsed.x || '').trim();
        if (x.length > 240) {
          x = `${x.slice(0, 237).trimEnd()}...`;
        }

        if (!facebook && !instagram && !tiktok && !x) {
          res.status(502).json({ error: 'Could not generate captions from this photo. Please try again.' });
          return;
        }

        res.json({ facebook, instagram, tiktok, x });
      } catch (err) {
        console.error('Caption generation error:', err);
        const formatted = formatGeminiError(
          err,
          'Could not write captions right now. You can type your captions manually below.',
        );
        res.status(formatted.status).json({ error: formatted.message });
      }
    },
  );

  // Assist writing a community WhatsApp message
  app.post('/api/messages/assist', requireStaffAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'AI writing assistant is not configured.' });
      return;
    }

    const draft = typeof req.body?.draft === 'string' ? req.body.draft.trim().slice(0, 1000) : '';
    const group = typeof req.body?.group === 'string' ? req.body.group.trim().slice(0, 100) : 'Residents';

    try {
      const prompt = draft
        ? `Improve and polish this community WhatsApp update from a mayor's office in Uganda to "${group}". Keep it to at most 3 short, friendly, clear sentences in plain English. Preserve the exact facts and never invent dates, times, or names. Output only the message text.\n\nDraft:\n${draft}`
        : `Write a short, friendly WhatsApp update template (at most 3 sentences) from a mayor's office in Uganda to "${group}". Keep it warm, clear, and polite, without inventing fake dates or specific project numbers. Output only the message text.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
      });

      const text = (response.text ?? '').trim();
      if (!text) {
        res.status(502).json({ error: 'Could not generate a message suggestion right now.' });
        return;
      }
      res.json({ text });
    } catch (err) {
      console.error('Message assist error:', err);
      const formatted = formatGeminiError(
        err,
        'Could not reach the writing assistant right now.',
      );
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Upload photo to private Telegram channel and return file_id
  app.post(
    '/api/photo',
    requireStaffAuth,
    upload.single('photo'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHANNEL_ID) {
        res.status(503).json({ error: 'Photo storage is not configured on the server.' });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Please choose a photo to upload.' });
        return;
      }

      try {
        const formData = new FormData();
        formData.append('chat_id', TELEGRAM_CHANNEL_ID);
        const arrayBuffer = req.file.buffer.buffer.slice(
          req.file.buffer.byteOffset,
          req.file.buffer.byteOffset + req.file.buffer.byteLength,
        ) as ArrayBuffer;
        const blob = new Blob([arrayBuffer], { type: req.file.mimetype });
        const ext = req.file.mimetype.split('/')[1] || 'jpg';
        formData.append('photo', blob, req.file.originalname || `civic-post.${ext}`);

        const tgRes = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendPhoto`, {
          method: 'POST',
          body: formData,
        });

        const tgData = (await tgRes.json()) as {
          ok?: boolean;
          result?: { photo?: Array<{ file_id: string; file_size?: number }> };
        };

        if (!tgRes.ok || !tgData.ok || !tgData.result?.photo?.length) {
          console.error('Telegram sendPhoto failed:', tgRes.status);
          res.status(502).json({ error: 'Could not save photo to archive. Please try again.' });
          return;
        }

        const photos = tgData.result.photo;
        const bestPhoto = photos[photos.length - 1];
        res.json({ file_id: bestPhoto.file_id });
      } catch (err) {
        console.error('Telegram upload error:', err);
        res.status(502).json({ error: 'Could not upload photo right now. Please try again.' });
      }
    },
  );

  // Stream photo from Telegram without ever exposing the bot token
  app.get('/api/photo/:fileId', requireStaffAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!TELEGRAM_BOT_TOKEN) {
      res.status(503).json({ error: 'Photo storage is not configured on the server.' });
      return;
    }

    const fileId = String(req.params.fileId || '').trim();
    if (!/^[A-Za-z0-9_-]{8,256}$/.test(fileId)) {
      res.status(400).json({ error: 'Invalid photo identifier.' });
      return;
    }

    try {
      const infoRes = await fetch(
        `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`,
      );
      const infoData = (await infoRes.json()) as {
        ok?: boolean;
        result?: { file_path?: string };
      };

      const filePath = infoData.result?.file_path;
      if (!infoRes.ok || !infoData.ok || !filePath) {
        res.status(404).json({ error: 'Photo could not be found.' });
        return;
      }

      const cleanPath = filePath.replace(/^\/+/, '');
      const fileRes = await fetch(`https://api.telegram.org/file/bot${TELEGRAM_BOT_TOKEN}/${cleanPath}`);
      if (!fileRes.ok) {
        res.status(502).json({ error: 'Could not load photo.' });
        return;
      }

      const contentType = inferImageMimeType(cleanPath, fileRes.headers.get('content-type'));
      const buffer = Buffer.from(await fileRes.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(buffer);
    } catch (err) {
      console.error('Telegram fetch error:', err);
      res.status(502).json({ error: 'Could not load photo.' });
    }
  });

  // Centralized social media dispatch placeholder
  app.post('/api/social/dispatch', requireStaffAuth, async (req: AuthenticatedRequest, res: Response) => {
    const postId = typeof req.body?.postId === 'string' ? req.body.postId : '';
    const channels = Array.isArray(req.body?.channels)
      ? req.body.channels.filter((c: unknown): c is string => typeof c === 'string' && c.trim().length > 0)
      : [];

    if (!postId || channels.length === 0) {
      res.status(400).json({ error: 'Post ID and at least one account are required.' });
      return;
    }

    const results = await dispatchToSocialChannels({
      postId,
      title: typeof req.body?.title === 'string' ? req.body.title : null,
      captions: typeof req.body?.captions === 'object' && req.body.captions ? req.body.captions : {},
      channels,
      photoFileId: typeof req.body?.photoFileId === 'string' ? req.body.photoFileId : null,
    });

    res.json({ results });
  });

  // Multer and API error handler
  app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Photo is too large. Please choose a photo under 10 MB.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(400).json({ error: err.message || 'Invalid request.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Application build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CivicConnect server running on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
