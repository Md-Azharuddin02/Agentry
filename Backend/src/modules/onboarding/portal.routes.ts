import { isIP } from 'node:net';
import { isDeepStrictEqual } from 'node:util';
import type { Agreement, Call, FormAnswer, Ok, OnboardingSetup, Portal } from '@agentry/shared';
import { CONSENT, checkAnswers, MAX_FILE_MB, nameProblem } from '@agentry/shared/onboarding';
import { type Request, Router, raw } from 'express';
import { z } from 'zod';
import { bookingPath } from '../../calendly/client.js';
import { one, transaction } from '../../db/pool.js';
import { syncCall } from '../../engine/calls.js';
import { documentsDone, FORM_DONE, finishPart, JOIN_ONBOARDING } from '../../engine/onboarding.js';
import { AppError, invalid, parseBody } from '../../http/errors.js';
import { saveDocument, sendSignedCopy, versionOf } from './documents.js';

const Submit = z.object({ answers: z.record(z.string(), z.unknown(), { error: 'Fill in the form first.' }) });

const Booked = z.object({ invitee: z.string({ error: 'Book a time first.' }) });

const Sign = z.object({
  version: z.string({ error: 'Read the agreement first.' }),
  name: z.string({ error: 'Type your full name.' }).trim(),
  agreed: z.literal(true, { error: 'Tick the box to agree.' }),
});

interface Visit {
  enrollment_id: number;
  setup: OnboardingSetup;
  name: string;
  organization: string;
  form_at: Date | null;
  answers: FormAnswer[] | null;
  form_done: boolean;
  call_ref: string;
  booked: Call | null;
  sent: string[];
  signature: (Agreement & { name: string; signed_at: string }) | null;
}

/** The token is the only key, and every bad link gets the same answer, so links can't be tested. */
async function visit(token: string): Promise<Visit> {
  const row = await one<Visit>(
    `SELECT o.enrollment_id, c.onboarding AS setup, s.name, g.name AS organization, o.form_at, o.answers, o.call_ref,
       ${FORM_DONE} AS form_done, CASE WHEN k.id IS NOT NULL THEN json_build_object('starts_at', k.starts_at, 'ends_at', k.ends_at,
         'reschedule_url', k.reschedule_url, 'cancel_url', k.cancel_url) END AS booked,
       ARRAY(SELECT field FROM documents WHERE enrollment_id = e.id) AS sent,
       CASE WHEN sg.name IS NOT NULL THEN to_jsonb(sg) END AS signature
     FROM enrollments e JOIN campaigns c ON c.id = e.campaign_id JOIN streamers s ON s.id = e.streamer_id
       CROSS JOIN organization g ${JOIN_ONBOARDING}
     WHERE o.token = $1 AND o.expires_at > now() AND (c.onboarding->>'enabled')::boolean`,
    [token],
  );
  if (!row)
    throw new AppError('NOT_FOUND', "This link doesn't work any more. Ask the person who sent it for a new one.");
  return row;
}

/** Our reference comes back with the booking, so we know whose it is. */
function bookingUrl(link: string, ref: string): string {
  const url = new URL(link);
  url.searchParams.set('utm_source', 'agentry');
  url.searchParams.set('utm_content', ref);
  return url.href;
}

/** Documents and the signature are one part of onboarding. Doing it twice changes nothing. */
async function finishDocuments(enrollmentId: number): Promise<void> {
  if (await documentsDone(enrollmentId)) await finishPart(enrollmentId, 'documents_done');
}

/** Our own proxy passes the visitor's address on; without it, this would be the proxy's. */
function visitorIp(req: Request): string | null {
  const ip = req.get('X-Visitor-IP') ?? req.ip ?? '';
  return isIP(ip) ? ip : null;
}

/** What a streamer can do without an account. */
export const portalRoutes = Router()
  .use('/portal', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  })
  .get('/portal/:token', async (req, res) => {
    const { setup, name, organization, form_at, form_done, call_ref, booked, sent, signature } = await visit(
      req.params.token,
    );
    const agreement = signature ?? setup.agreement;
    res.json({
      organization,
      first_name: name.split(/\s+/)[0] ?? name,
      title: setup.title,
      intro: setup.intro,
      fields: setup.fields,
      submitted_at: form_at?.toISOString() ?? null,
      call: setup.call
        ? {
            minutes: setup.call.minutes,
            booking_url: form_done && !booked ? bookingUrl(setup.call.url, call_ref) : null,
            booked,
          }
        : null,
      documents: (setup.documents ?? []).map((d) => ({ ...d, sent: sent.includes(d.id) })),
      agreement: agreement
        ? {
            title: agreement.title,
            text: agreement.text,
            version: versionOf(agreement),
            signed: signature && { name: signature.name, at: new Date(signature.signed_at).toISOString() },
          }
        : null,
    } satisfies Portal);
  })
  .post('/portal/:token/form', async (req, res) => {
    const { enrollment_id: id, setup } = await visit(req.params.token);
    if (!setup.fields.length) throw new AppError('CONFLICT', 'There are no questions to answer.');
    const { answers, errors } = checkAnswers(setup.fields, parseBody(Submit, req.body).answers);
    if (Object.keys(errors).length)
      throw new AppError('VALIDATION_ERROR', 'Some answers need another look.', { fields: errors });
    const stored = setup.fields.flatMap(({ id: field, label, type }): FormAnswer[] => {
      const value = answers[field];
      return value === undefined ? [] : [{ id: field, label, type, value }];
    });
    const first = await transaction(async (db) => {
      // The update is the claim: only one submission can find form_at empty.
      const { rowCount } = await db.query(
        'UPDATE onboardings SET form_at = now(), answers = $2 WHERE enrollment_id = $1 AND form_at IS NULL',
        [id, JSON.stringify(stored)],
      );
      if (rowCount)
        await db.query("INSERT INTO events (enrollment_id, text) VALUES ($1, 'Onboarding form submitted')", [id]);
      return Boolean(rowCount);
    });
    if (!first) {
      const before = (await visit(req.params.token)).answers ?? [];
      if (!isDeepStrictEqual(Object.fromEntries(before.map((a) => [a.id, a.value])), { ...answers }))
        throw new AppError(
          'CONFLICT',
          'This form was already sent. To change an answer, message the person who sent it.',
        );
    }
    // Also on a repeat: the first try may have been cut off right here. Doing it twice changes nothing.
    await finishPart(id, 'form_submitted');
    res.json({ ok: true } satisfies Ok);
  })
  // Their page saw the booking. The webhook says the same, but may be late, or not set up.
  .post('/portal/:token/call', async (req, res) => {
    const { enrollment_id } = await visit(req.params.token);
    const { invitee } = parseBody(Booked, req.body);
    if (!bookingPath(invitee) || !(await syncCall(invitee, enrollment_id)))
      throw invalid("We couldn't find that booking. Please try again.");
    res.json({ ok: true } satisfies Ok);
  })
  // The body is the file itself. The link is checked before any of it is read.
  .put(
    '/portal/:token/documents/:field',
    async (req, res, next) => {
      const { enrollment_id, setup } = await visit(req.params.token);
      const field = setup.documents?.find((d) => d.id === req.params.field);
      if (!field) throw new AppError('NOT_FOUND', "This document isn't needed any more.");
      Object.assign(res.locals, { enrollment_id, field });
      next();
    },
    raw({ type: () => true, limit: `${MAX_FILE_MB}mb` }),
    async (req, res) => {
      const { enrollment_id, field } = res.locals as { enrollment_id: number; field: { id: string; label: string } };
      if (!Buffer.isBuffer(req.body)) throw invalid('Choose a file first.');
      await saveDocument(enrollment_id, field, req.body, req.get('X-File-Name') ?? '');
      await finishDocuments(enrollment_id);
      res.json({ ok: true } satisfies Ok);
    },
  )
  .post('/portal/:token/agreement', async (req, res) => {
    const { enrollment_id: id, setup, signature } = await visit(req.params.token);
    const { version, name } = parseBody(Sign, req.body);
    const problem = nameProblem(name);
    if (problem) throw invalid(problem);
    const agreement = signature ?? setup.agreement;
    if (!agreement) throw new AppError('CONFLICT', 'There is nothing to sign.');
    if (versionOf(agreement) !== version)
      throw new AppError('CONFLICT', 'The agreement has changed since you opened this page. Please read it again.');
    const first = await transaction(async (db) => {
      const { rowCount } = await db.query(
        `INSERT INTO signatures (enrollment_id, title, text, version, consent, name, ip, browser)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
        [
          id,
          agreement.title,
          agreement.text,
          version,
          CONSENT,
          name,
          visitorIp(req),
          req.get('User-Agent')?.slice(0, 500) ?? null,
        ],
      );
      if (rowCount)
        await db.query('INSERT INTO events (enrollment_id, text) VALUES ($1, $2)', [id, `Agreement signed by ${name}`]);
      return Boolean(rowCount);
    });
    if (!first && (await visit(req.params.token)).signature?.name !== name)
      throw new AppError('CONFLICT', 'This agreement was already signed.');
    await finishDocuments(id);
    res.json({ ok: true } satisfies Ok);
  })
  // Their own copy to keep.
  .get('/portal/:token/agreement', async (req, res) => {
    await sendSignedCopy(res, (await visit(req.params.token)).enrollment_id, false);
  });
