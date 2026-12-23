import { createHash } from 'node:crypto';
import type { Agreement } from '@agentry/shared';
import type { Response } from 'express';
import { env } from '../../config/env.js';
import { one, transaction } from '../../db/pool.js';
import { AppError, invalid } from '../../http/errors.js';

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

/** Changes whenever a word of the agreement does. */
export const versionOf = ({ title, text }: Agreement) => sha256(`${title}\n\n${text}`);

const kinds = [
  { type: 'application/pdf', start: Buffer.from('%PDF-'), extension: /\.pdf$/i, add: '.pdf' },
  { type: 'image/jpeg', start: Buffer.from([0xff, 0xd8, 0xff]), extension: /\.jpe?g$/i, add: '.jpg' },
  { type: 'image/png', start: Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), extension: /\.png$/i, add: '.png' },
];

/** The name as a plain file name, always ending in what the file really is. */
function fileName(given: string, { extension, add }: (typeof kinds)[number]): string {
  let name = given;
  try {
    name = decodeURIComponent(given);
  } catch {
    // Not encoded: use it as it came.
  }
  // Without folders, control characters, or marks that make "gpj.exe" read as "exe.jpg".
  name = name
    .replace(/[\p{C}/\\:*?"<>|]/gu, ' ')
    .trim()
    .slice(-150);
  return extension.test(name) ? name : `${name || 'document'}${add}`;
}

const storage = 'SELECT coalesce(sum(size), 0)::float8 AS used FROM documents';
export const fileStorage = async () => ({
  used: (await one<{ used: number }>(storage))?.used ?? 0,
  limit: env.FILES_LIMIT_MB * 1024 * 1024,
});

/** Keeps a file. The same one again changes nothing; a different one is refused, so nothing is ever overwritten. */
export async function saveDocument(
  enrollmentId: number,
  field: { id: string; label: string },
  file: Buffer,
  givenName: string,
): Promise<void> {
  const kind = kinds.find(({ start }) => file.subarray(0, start.length).equals(start));
  if (!kind) throw invalid('Send a PDF, JPG or PNG file.');
  const hash = sha256(file);
  await transaction(async (db) => {
    // One at a time, so files arriving together can't go over the limit.
    await db.query("SELECT pg_advisory_xact_lock(hashtext('agentry documents'))");
    const { rows } = await db.query<{ sha256: string }>(
      'SELECT sha256 FROM documents WHERE enrollment_id = $1 AND field = $2',
      [enrollmentId, field.id],
    );
    if (rows[0]?.sha256 === hash) return;
    if (rows[0])
      throw new AppError(
        'CONFLICT',
        'This document was already sent. To change it, message the person who sent you the link.',
      );
    const { used } = (await db.query<{ used: number }>(storage)).rows[0] ?? { used: 0 };
    if (used + file.length > env.FILES_LIMIT_MB * 1024 * 1024) {
      console.error(`no room for documents: ${used} bytes used of ${env.FILES_LIMIT_MB} MB`);
      throw new AppError(
        'CONFLICT',
        "We can't take more files right now. Please tell the person who sent you the link.",
      );
    }
    await db.query(
      `INSERT INTO documents (enrollment_id, field, label, name, type, size, sha256, data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [enrollmentId, field.id, field.label, fileName(givenName, kind), kind.type, file.length, hash, file],
    );
    await db.query('INSERT INTO events (enrollment_id, text) VALUES ($1, $2)', [
      enrollmentId,
      `Document sent: ${field.label}`,
    ]);
  });
}

/** Always as a download: a file from outside must never open as a page of ours. */
export function sendFile(res: Response, name: string, type: string, data: Buffer | string): void {
  res.attachment(name).set({
    'Content-Type': type,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(data);
}

/** The signed agreement as a text file. The team's copy also has the connection details. */
export async function sendSignedCopy(res: Response, enrollmentId: number, forTeam: boolean): Promise<void> {
  const s = await one<
    Record<'title' | 'text' | 'version' | 'consent' | 'name' | 'organization', string> & {
      signed_at: Date;
      ip: string | null;
      browser: string | null;
    }
  >('SELECT s.*, g.name AS organization FROM signatures s CROSS JOIN organization g WHERE enrollment_id = $1', [
    enrollmentId,
  ]);
  if (!s) throw new AppError('NOT_FOUND', "This agreement hasn't been signed yet.");
  const record = [
    `Agreement with: ${s.organization}`,
    `Agreed to: "${s.consent}"`,
    `Signed by typing: ${s.name}`,
    `Signed at: ${s.signed_at.toISOString()}`,
    ...(forTeam ? [`IP address: ${s.ip ?? 'unknown'}`, `Browser: ${s.browser ?? 'unknown'}`] : []),
    `SHA-256 of the title and text: ${s.version}`,
  ];
  sendFile(
    res,
    `Agreement - ${s.name.replace(/[^\p{L}\p{N} .-]/gu, '')}.txt`,
    'text/plain; charset=utf-8',
    // The mark at the start makes Windows show accents correctly.
    `\uFEFF${s.title}\n\n${s.text}\n\n${'-'.repeat(40)}\n${record.join('\n')}\n`,
  );
}
