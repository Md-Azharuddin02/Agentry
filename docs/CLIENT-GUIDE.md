# Agentry: a short guide for the team

Agentry messages streamers on Discord and by email, waits, reminds them, and stops when they have done what you asked. You step in when someone needs a person.

## Run a campaign

1. **Create it.** Campaigns → Create campaign. Give it a name, what you want from each streamer (the goal), and the booking or form link.
2. **Add streamers.** Import streamers → paste from a spreadsheet or choose a CSV file. Columns: name, email, Discord, notes.
3. **Set the steps.** Open the Workflow tab. Either add steps yourself (message, wait, check their reply), or click Draft with AI, describe what you want in plain words, and change what it suggests. The more you tell it (who you are, what is in it for the streamer, which channels), the better the draft.
4. **Publish** the workflow. Nothing you edit reaches streamers until you publish.
5. **Launch.** Agentry now works by itself. You can pause at any time.

## Know when someone has booked

Open the campaign's Details tab and copy the **Webhook address** into Cal.com or your form tool. Streamers are then marked completed when they book or submit.

- They are recognised by email address. Booking links to cal.com also carry a private code, so another email address works too.
- For people you only know on Discord, add a question to your form with the word "Discord" in it, asking for their username.
- You can always mark someone completed by hand.

## Onboard streamers

Each streamer gets a private page with your questions. They don't need an account.

1. **Set the questions.** Open the campaign's Onboarding tab, turn onboarding on, and change the starter questions to fit. Preview shows what streamers see.
2. **Send the link.** In the workflow, open a message, choose Insert detail → Onboarding link. Each streamer gets their own. To send one by hand, open **Onboarding**, choose the streamer and copy their link.
3. **Add a call, if you want one.** Under Call, choose a meeting from your Calendly. Streamers pick a time right after the form. Set your free hours and the video link in Calendly.
4. **Ask for documents and a signature, if you need them.** On the same tab, add the documents streamers must send, and paste your agreement. They come after the call is booked.
5. **Follow progress.** The Onboarding page shows how far each streamer is. Open one to see their answers and call, and to download their documents and signed agreement.

| Onboarding status | It means                                   |
| ----------------- | ------------------------------------------ |
| Not invited       | They have no link yet                      |
| Pending           | They have a link but haven't sent the form |
| Form submitted    | The form is in; they still have to book    |
| Call booked       | The call is still to come                  |
| Documents pending | Files to send, or the agreement to sign    |
| Completed         | Everything is done, and the call is over   |

- When someone has finished every part, their reminders stop by themselves.
- Calendly emails them the confirmation. Agentry reminds them a day and an hour before, on Discord or by email.
- The campaign's owner gets an email when a call is booked, moved, cancelled or coming up. If nobody owns the campaign, the whole team does. Turn it off in Settings → Notifications.
- If a call is cancelled, that streamer is handed to you. They can book again with the same link.
- Agentry can't tell whether someone showed up. "Completed" means the time of the call has passed.
- A link works for 30 days. A new link turns the old one off. Anyone who has the link can fill in the form, so share it only with that streamer.
- The form and each document can be sent once. If a file is wrong, delete it: the streamer can then send it again.
- Documents can be PDF, JPG or PNG, up to 10 MB each. Settings → Connections shows how much room is left. Delete IDs and other private files when you no longer need them. Files aren't checked for viruses, so open them with care.
- **What a signature proves:** that someone with that private link ticked the box and typed that name, for exactly that text, at that time. It doesn't prove who they are. Ask a lawyer whether that is enough for your contracts.
- Changing the agreement doesn't affect people who already signed. Deleting a campaign deletes its documents and signed agreements, so download what you must keep.

## Every day

- **Dashboard** shows what needs you first. **My work** covers campaigns you own; **All work** covers the whole team. Members start on My work. Change a campaign's owner in its Details tab.
- **Inbox** holds every reply. A clear "yes" moves on at once if your workflow checks their reply next; otherwise the wait runs its course. A clear "no" stops it. Anything unclear waits for you.
- **Someone who unsubscribed** can't be emailed any more, not even by hand. Their profile says so.
- Someone who said yes but didn't finish within two days is handed to you, so nobody is forgotten.
- After you answer someone, choose **Resume** to let the workflow carry on, or mark them completed or stopped.

## What the statuses mean

| You see               | It means                                                      |
| --------------------- | ------------------------------------------------------------- |
| Needs a reply         | They asked something, or it's time for a personal follow-up   |
| Completed             | They did what you asked                                       |
| Stopped               | They said no, unsubscribed, or you stopped it                 |
| No response           | The workflow finished without an answer                       |
| Failed                | A message couldn't be sent. Open it to see why, then retry    |
| Connection: "Problem" | Discord or email needs fixing. Messages wait and are not lost |

## Good to know

- **Discord:** the bot can only message people who are in your Discord server and allow direct messages. Others are skipped, so follow a Discord step with an email.
- **Email limit:** there is a daily limit. Messages over it go out as soon as there is room again.
- **Another address:** a reply from an email address you don't have on file stays in the mailbox and doesn't show in Agentry.
- **Team:** to add someone, an admin opens Settings → Team and permissions → Add member, chooses a password and shares it privately. Members don't see that section, or Organization.

## For whoever runs the server

- Settings are environment variables on the API; [Backend/.env.example](../Backend/.env.example) explains each one. Restart after a change.
- **Calendly:** in Calendly, open the Profile menu → Developer → Personal access tokens, make one with `users:read`, `event_types:read`, `scheduled_events:read` and `webhooks:write`, and set it as `CALENDLY_TOKEN`. The name must be exactly `CALENDLY_TOKEN`. Without `users:read` and `webhooks:write`, calls can still be booked, but moved or cancelled ones are only noticed before each reminder. Only that person's meetings can be chosen. If the server sleeps when idle, reminders can be late.
- **Changing a password or key:** create the new one, replace it in the API's settings, restart, check Settings → Connections, then delete the old one.
- **Is it up?** Open `/health` on the API address. `"status": "ok"` means the server and the database are working.
- **Nothing is going out:** check that the campaign is launched, Connections shows no problem, the daily limit isn't reached, and `TEST_RECIPIENTS_ONLY` is off on the live server.
