# Backend: API, database, email and Discord

Approved in chat on 2026-12-22 (first version sends on both email and Discord). The API contract stays in [API.md](../../API.md) and the system design in [ARCHITECTURE.md](../../ARCHITECTURE.md); this note records what was decided on top of them.

**Why:** replace the sample data so the agency can run real campaigns.

**Goals:** real sign-in and roles; every screen saved in Postgres; published workflows that run by themselves; email through Brevo; Discord direct messages; replies recorded and acted on; staging that can never message a real streamer.

**Not now:** Claude (drafting, reply reading), password reset, bounce tracking, moving staging off sample data before its hosting exists.

## Approaches

| Choice            | Picked                                                   | Not picked, and why                                              |
| ----------------- | -------------------------------------------------------- | ---------------------------------------------------------------- |
| First version     | Email and Discord                                        | Email first: sooner, but leaves half the workflow steps unusable |
| Brevo             | SMTP relay                                               | HTTP API: ties the code to one provider for no gain here         |
| Replies           | Read a mailbox over IMAP                                 | Brevo inbound parsing: needs a domain with its own mail records  |
| Running workflows | Postgres as the queue, in the API process                | Redis queue: a second service for tiny volume                    |
| Workflow rules    | One copy in `Shared/`, used by the editor and the server | A second copy in the backend: they would drift apart             |

## Rules decided here

- **Who can be messaged:** outside production, and on staging, only addresses in `TEST_RECIPIENTS`. An empty list means nobody.
- **Unsubscribe:** every automated email has a link. Using it stops all outreach to that streamer and blocks later automated emails to them.
- **Daily limit:** `EMAIL_DAILY_LIMIT` automated and manual emails in any 24 hours (280 by default, which leaves room for team notifications under Brevo's 300). The rest wait.
- **Connection down:** steps wait and try again; it does not use up a streamer's retries.
- **Goal reached:** completes the streamer, unless a "booking or form" step is still ahead. Then they jump straight to that step, so its "Yes" path can run, and complete when it ends.
- **Reading replies:** keyword rules only. "No" stops outreach, a clear "yes" continues, and anything unclear waits for a person.
- **Mailbox privacy:** only mail from known streamers is downloaded. Nothing in the mailbox is changed.
- **Removed teammates** are signed out and blocked; their name stays on past messages and comments.
