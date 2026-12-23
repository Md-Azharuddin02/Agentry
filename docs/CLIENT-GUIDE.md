# Agentry: a short guide for the team

Agentry messages streamers on Discord and by email, waits, reminds them, and stops when they have done what you asked. You step in when someone needs a person.

## Run a campaign

1. **Create it.** Campaigns → Create campaign. Give it a name, what you want from each streamer (the goal), and the booking or form link.
2. **Add streamers.** Import streamers → paste from a spreadsheet or choose a CSV file. Columns: name, email, Discord, notes.
3. **Set the steps.** Open the Workflow tab. Either add steps yourself (message, wait, check their reply), or click Draft with AI, describe what you want in plain words, and change what it suggests.
4. **Publish** the workflow. Nothing you edit reaches streamers until you publish.
5. **Launch.** Agentry now works by itself. You can pause at any time.

## Know when someone has booked

Open the campaign's Details tab and copy the **Webhook address** into Cal.com or your form tool. Streamers are then marked completed when they book or submit.

- They are recognised by email address. Booking links to cal.com also carry a private code, so another email address works too.
- For people you only know on Discord, add a question to your form with the word "Discord" in it, asking for their username.
- You can always mark someone completed by hand.

## Every day

- **Dashboard** shows what needs you first. **My work** covers campaigns you own; **All work** covers the whole team. Members start on My work. Change a campaign's owner in its Details tab.
- **Inbox** holds every reply. A clear "yes" continues the workflow and a clear "no" stops it. Anything unclear waits for you.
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
- **Changing a password or key:** create the new one, replace it in the API's settings, restart, check Settings → Connections, then delete the old one.
- **Is it up?** Open `/health` on the API address. `"status": "ok"` means the server and the database are working.
- **Nothing is going out:** check that the campaign is launched, Connections shows no problem, the daily limit isn't reached, and `TEST_RECIPIENTS_ONLY` is off on the live server.
