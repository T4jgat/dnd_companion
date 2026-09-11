import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { Request, Response, Router } from 'express';
import multer from 'multer';
import { requireGm } from '../middleware/auth.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 2 * 1024 * 1024 },
});

function detectRaster(buffer: Buffer): { extension: string; mime: string } | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { extension: 'png', mime: 'image/png' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: 'jpg', mime: 'image/jpeg' };
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { extension: 'webp', mime: 'image/webp' };
  }
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))) {
    return { extension: 'gif', mime: 'image/gif' };
  }
  return null;
}

export function createUploadRouter(uploadDir: string): Router {
  const router = Router();
  router.post('/uploads/icons', requireGm, upload.single('file'), async (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ code: 'FILE_REQUIRED', message: 'Файл не передан' });
      return;
    }
    const detected = detectRaster(req.file.buffer);
    if (!detected || detected.mime !== req.file.mimetype) {
      res.status(415).json({ code: 'UNSUPPORTED_IMAGE', message: 'Разрешены PNG, JPEG, WEBP и GIF с корректной сигнатурой' });
      return;
    }
    await fs.mkdir(uploadDir, { recursive: true });
    const filename = `${crypto.randomUUID()}.${detected.extension}`;
    await fs.writeFile(path.join(uploadDir, filename), req.file.buffer, { flag: 'wx', mode: 0o640 });
    res.status(201).json({ success: true, url: `/uploads/${filename}`, mimeType: detected.mime, size: req.file.size });
  });

  router.use((error: unknown, _req: Request, res: Response, next: (error?: unknown) => void) => {
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ code: 'FILE_TOO_LARGE', message: 'Максимальный размер файла — 2 МБ' });
      return;
    }
    next(error);
  });
  return router;
}
