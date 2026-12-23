import type { CallType, FieldType, Ok, OnboardingDetail, OnboardingRow, OnboardingSetup } from '@agentry/shared';
import { fieldTypes, MAX_AGREEMENT, setupProblems, starterSetup } from '@agentry/shared/onboarding';
import { Router } from 'express';
import { z } from 'zod';
import { callTypes } from '../../calendly/client.js';
import { many, one, pool, transaction } from '../../db/pool.js';
import {
  finishThoseDone,
  HAS_ONBOARDING,
  JOIN_ONBOARDING,
  LINK_LIFE,
  linkFor,
  newToken,
  STATUS,
} from '../../engine/onboarding.js';
import { addEvent } from '../../engine/progress.js';
import { AppError, idParam, invalid, missing, parseBody } from '../../http/errors.js';
import { userOf } from '../../http/requireUser.js';
import { sendFile, sendSignedCopy } from './documents.js';

const Setup = z.object({
  enabled: z.boolean({ error: 'Choose on or off.' }),
  title: z.string().trim().max(120, 'Keep the page title under 120 characters.'),
  intro: z.string().trim().max(2000, 'Keep the welcome text under 2,000 characters.'),
  fields: z.array(
    z.object({
      id: z.string().min(1).max(40),
      type: z.enum(Object.keys(fieldTypes) as FieldType[], { error: 'Choose a type for every question.' }),
      label: z.string().trim().max(200, 'Keep questions under 200 characters.'),
      hint: z.string().trim().max(300, 'Keep hints under 300 characters.').optional(),
      required: z.boolean(),
      options: z.array(z.string().trim().min(1).max(100, 'Keep choices under 100 characters.')).optional(),
    }),
  ),
  call: z.object({ id: z.string().max(300) }).optional(),
  documents: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        label: z.string().trim().max(200, 'Keep document names under 200 characters.'),
        required: z.boolean(),
      }),
    )
    .optional(),
  agreement: z
    .object({
      title: z.string().trim().max(200, 'Keep the agreement title under 200 characters.'),
      text: z
        .string()
        .trim()
        .max(MAX_AGREEMENT, `Keep the agreement under ${MAX_AGREEMENT.toLocaleString('en')} characters.`),
    })
    .optional(),
});

const SELECT = `SELECT e.id AS enrollment_id, json_build_object('id', s.id, 'name', s.name) AS streamer,
    json_build_object('id', c.id, 'name', c.name) AS campaign, ${STATUS} AS status,
    CASE WHEN o.token IS NOT NULL THEN o.expires_at END AS expires_at, o.created_at AS invited_at, o.form_at AS submitted_at,
    k.starts_at AS call_at`;
const FROM = `FROM enrollments e JOIN streamers s ON s.id = e.streamer_id JOIN campaigns c ON c.id = e.campaign_id
  ${JOIN_ONBOARDING}`;

async function getSetup(id: number): Promise<OnboardingSetup> {
  const row = await one<{ onboarding: OnboardingSetup | null }>('SELECT onboarding FROM campaigns WHERE id = $1', [id]);
  if (!row) throw missing('Campaign');
  return row.onboarding ?? starterSetup;
}

async function getDetail(id: number): Promise<OnboardingDetail> {
  const row = await one<
    OnboardingRow & Pick<OnboardingDetail, 'answers' | 'call' | 'documents' | 'signature'> & { token: string | null }
  >(
    `${SELECT}, o.token, o.answers, CASE WHEN k.id IS NOT NULL THEN json_build_object('starts_at', k.starts_at,
       'ends_at', k.ends_at, 'place', k.place, 'reschedule_url', k.reschedule_url, 'cancel_url', k.cancel_url) END AS call,
       coalesce((SELECT json_agg(json_build_object('id', d.id, 'label', d.label, 'name', d.name, 'size', d.size,
         'uploaded_at', d.uploaded_at) ORDER BY d.id) FROM documents d WHERE d.enrollment_id = e.id), '[]') AS documents,
       CASE WHEN sg.name IS NOT NULL THEN json_build_object('title', sg.title, 'name', sg.name, 'signed_at', sg.signed_at,
         'ip', sg.ip, 'browser', sg.browser) END AS signature
     ${FROM} WHERE e.id = $1 AND ${HAS_ONBOARDING}`,
    [id],
  );
  if (!row) throw missing('Onboarding');
  const { token, ...rest } = row;
  return { ...rest, link: token && linkFor(token) };
}

/** The meeting as Calendly has it now. The saved copy does when Calendly can't be reached. */
async function findCall(id: string, saved?: CallType): Promise<CallType> {
  const list = await callTypes().catch((e) => {
    if (e instanceof AppError && saved?.id === id) return [saved];
    throw e;
  });
  const found = list.find((t) => t.id === id);
  if (!found) throw invalid('That meeting is no longer in Calendly. Choose another one.');
  return found;
}

/** For the team. */
export const onboardingRoutes = Router()
  .get('/campaigns/:id/onboarding', async (req, res) => {
    res.json(await getSetup(idParam(req, 'Campaign')));
  })
  .put('/campaigns/:id/onboarding', async (req, res) => {
    const id = idParam(req, 'Campaign');
    const { call, ...rest } = parseBody(Setup, req.body);
    const setup: OnboardingSetup = call ? { ...rest, call: await findCall(call.id, (await getSetup(id)).call) } : rest;
    const problems = setupProblems(setup);
    if (problems.length) throw invalid(problems.join('\n'));
    await pool.query('UPDATE campaigns SET onboarding = $2 WHERE id = $1', [id, setup]);
    await finishThoseDone(id);
    res.json(await getSetup(id));
  })
  .get('/calendly/event-types', async (_req, res) => {
    res.json(await callTypes());
  })
  .get('/onboardings', async (_req, res) => {
    res.json(
      await many<OnboardingRow>(
        `${SELECT} ${FROM} WHERE ${HAS_ONBOARDING} ORDER BY coalesce(o.form_at, o.created_at) DESC NULLS LAST, e.id DESC`,
      ),
    );
  })
  .get('/enrollments/:id/onboarding', async (req, res) => {
    res.json(await getDetail(idParam(req, 'Onboarding')));
  })
  // Makes the link, or a new one that replaces it.
  .post('/enrollments/:id/onboarding/link', async (req, res) => {
    const id = idParam(req, 'Onboarding');
    const { invited_at } = await getDetail(id);
    await transaction(async (db) => {
      await db.query(
        `INSERT INTO onboardings (enrollment_id, token, expires_at) VALUES ($1, $2, now() + ${LINK_LIFE})
         ON CONFLICT (enrollment_id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at`,
        [id, newToken()],
      );
      await db.query('INSERT INTO events (enrollment_id, text) VALUES ($1, $2)', [
        id,
        `${invited_at ? 'New onboarding link' : 'Onboarding link'} made by ${userOf(res).name}`,
      ]);
    });
    res.json(await getDetail(id));
  })
  .delete('/enrollments/:id/onboarding/link', async (req, res) => {
    const id = idParam(req, 'Onboarding');
    const { rowCount } = await pool.query(
      'UPDATE onboardings SET token = NULL WHERE enrollment_id = $1 AND token IS NOT NULL',
      [id],
    );
    if (rowCount) await addEvent(id, `Onboarding link turned off by ${userOf(res).name}`);
    res.json({ ok: true } satisfies Ok);
  })
  .get('/enrollments/:id/onboarding/agreement', async (req, res) => {
    await sendSignedCopy(res, idParam(req, 'Onboarding'), true);
  })
  .get('/documents/:id', async (req, res) => {
    const file = await one<{ name: string; type: string; data: Buffer }>(
      'SELECT name, type, data FROM documents WHERE id = $1',
      [idParam(req, 'Document')],
    );
    if (!file) throw missing('Document');
    sendFile(res, file.name, file.type, file.data);
  })
  // For good. The streamer can then send it again.
  .delete('/documents/:id', async (req, res) => {
    const gone = await one<{ enrollment_id: number; label: string }>(
      'DELETE FROM documents WHERE id = $1 RETURNING enrollment_id, label',
      [idParam(req, 'Document')],
    );
    if (!gone) throw missing('Document');
    await addEvent(gone.enrollment_id, `Document deleted by ${userOf(res).name}: ${gone.label}`);
    res.json({ ok: true } satisfies Ok);
  });
