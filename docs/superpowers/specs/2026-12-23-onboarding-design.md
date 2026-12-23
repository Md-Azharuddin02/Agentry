# Streamer onboarding: design

**Why:** after a streamer says yes, the agency still collects details, books a call and gets papers signed by hand. Onboarding moves that into one private page per streamer, and lets each finished part steer the campaign's workflow.

## Decisions made by the user (2026-12-23)

| Question | Chosen                                     | Not chosen, and why                                                                                                     |
| -------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Calendar | Calendly                                   | Google Calendar: we would build slots, rescheduling and cancelling ourselves, and a service account can't invite guests |
| Files    | The current Postgres database, with limits | Cloudflare R2: more room, but another service to set up. Revisit when files near the limit                              |
| Signing  | Built in: read, tick, type your full name  | Drawn signature: proves nothing more. Signing service: stronger evidence, but needs a paid account                      |
| Delivery | Three phases, with a review after each     | All at once                                                                                                             |

## Approaches

1. **A setting on the campaign plus one row per enrollment (chosen).** Each campaign says what it needs. The existing workflow engine sends the link, reminds and stops.
2. A separate onboarding engine with its own steps and reminders. Two engines would message the same person without knowing about each other.
3. Outside form tools (Tally, Typeform) through the goal webhook. Already possible today, but there is no private link, progress or answers in the app.

## How it works

- **Setup.** Campaign → Onboarding: turn it on, write the title and welcome text, and choose the questions. Every campaign has its own.
- **Link.** `{{onboarding_link}}` in any workflow message becomes `<app>/welcome/<token>`. Teammates can also copy it by hand. No account needed.
- **Parts.** Phase 1 has the form. Phase 2 adds the call, phase 3 documents and the agreement. Onboarding is complete when every part the campaign asks for is done.
- **Status** is worked out from what has been done, never stored, so it can't disagree with the facts.
- **Workflow.** A finished part jumps the streamer to the next step ahead that asks about it, so reminders in between are never sent. When everything is done, the campaign's goal is reached, exactly as with a booking today.

## Rules

- **Token:** 192 random bits, one per streamer and campaign. Valid for 30 days from the last message that carried it. Replacing it or turning it off ends the old one at once. Stored readable, like the webhook and unsubscribe tokens, because reminders must repeat it; the answers it protects are in the same database.
- **One answer for every bad link** (wrong, expired, replaced, onboarding off), so links can't be tested.
- **The page never shows answers back**, so a forwarded link doesn't reveal personal details.
- **No limit on wrong links per address:** behind Cloudflare many people share one address, so a limit would lock out real streamers, and guessing 192 bits isn't possible anyway.
- **One submission per link**, claimed in one database statement. The same answers again succeed quietly (a retry); different answers are refused.
- **Answers keep the question's wording**, so later changes to the form don't change what was answered.
- The same rules check the form in the browser, the API and the sample data (`Shared/src/onboarding.ts`).

## Calls (phase 2)

- **Calendly's page in a frame**, not our own calendar: free times, time zones, rescheduling and cancelling stay theirs.
- **Calendly is always asked for the booking.** The page and the webhook only say that something changed, so a forged, repeated or late message can't do harm, and it also works before webhooks do.
- **Matched by a reference in the link**, separate from the private token, which Calendly never sees.
- **Completed once the call is over.** The workflow stops chasing as soon as it is booked.
- **Cancelling** goes to a person instead of restarting reminders: they may have a reason.
- **Two bookings:** the newest counts, and the timeline asks the team to cancel the other.
- **One confirmation, not two:** Calendly always emails one, so Agentry only adds Discord.

Limits: no-shows aren't tracked; one Calendly account per server; reminders wait while the server sleeps.

## Documents and agreement (phase 3)

- **After the call is booked,** without waiting for it to take place, so a streamer can finish in one visit. While the call is still to come, the status stays "Call booked"; the details show what is missing.
- **Each document is sent once** and never overwritten. A teammate deletes a wrong one, which lets the streamer send it again.
- **The file decides its type,** not its name. PDF, JPG and PNG only: what phones and scanners make, and nothing that runs macros.
- **10 MB a file, 500 MB in all** (`FILES_LIMIT_MB`), half of Neon's free plan.
- **You sign what you saw.** The page sends back a fingerprint of the text; if the team changed it meanwhile, signing is refused and the new text shown.
- **Both sides get a copy** of the text with its record. The streamer's copy leaves out the IP address and browser, because the link may be forwarded.

Limits: no virus scan; no identity check; one agreement per campaign, in plain text; nobody countersigns in the app.

## Phases

1. **Links, forms, tracking (built).** Setup tab, streamer page, team overview, answers, workflow link and condition.
2. **Calls (built).** Calendly on the page, signed webhook, booking / rescheduling / cancelling, confirmations and reminders to both sides through the existing channels and test-recipient guard. Needs a Calendly access token.
3. **Documents and agreement (built).** Uploads (type, size and total limits), typed signature with an audit record.

Not planned: streamer accounts, changing answers after sending, form logic ("show this if…"), several languages.
