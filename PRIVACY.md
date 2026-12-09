# Writ privacy notice

DRAFT, not yet reviewed by a lawyer. Last updated: 8 December 2026.

Writ is run by Adarsh R, an individual ("we"). Contact for privacy and deletion requests: adarsh.r.1740@gmail.com.

## Who this covers

Writ is by invitation only. A **client** is the customer account. A client has one or more **companies**. A client owner invites the people who work in those companies. This notice covers the people who use Writ and the content they put in it.

## What we store, and why

| Data | Why | Who can see it |
|---|---|---|
| Your email address and display name | To sign you in and show who did what | You, the people in your companies, Writ admins |
| Your sign-in details (a password hash, or the sign-in method you use) | To sign you in | Only the sign-in service. We cannot read your password |
| Your company's content: pieces, drafts, sections, house-file documents, formats, voices, research and sources | This is the service | The people in that company, Writ admins (see below) |
| Your private Ask Writ chats | To answer you and keep the chat | Only you. Admins cannot read them |
| Usage records: which AI task ran, which model, tokens, cost, and who ran it | To show costs and limits | The people in the company, Writ admins |
| Your company's AI provider keys and publishing credentials (for example WordPress) | To call your AI provider and publish for you | Stored encrypted. Nobody reads them back through the app, and admins cannot read them |
| Invitations (email, role, date) | To let people join | The inviter, Writ admins |
| A log of every time a Writ admin reads company data | So clients can see who looked | The client owner (as "Writ staff"), Writ admins |

We do not sell your data. We do not use your content to train AI models ourselves.

## Writ admin access

A small number of Writ platform admins (today: the operator) can read a company's team list, pieces and their text, house-file documents and monthly usage totals, to run and support the service. They read only, through screens that cannot change your data. **Each read is written to an access log.** The client owner can see that log on the Client page, with the time, the company and what was read. Admins cannot read private Ask Writ chats, AI provider keys or publishing credentials.

## Who else handles your data

- **Supabase** hosts the database and sign-in service.
- **Oracle Cloud** hosts the Writ web application and the encrypted backups.
- **GitHub** holds a private repository of encrypted database backups.
- **Your AI provider** (Anthropic, OpenAI or Google Gemini, whichever your company chooses). When you run an AI task, the text it needs is sent to that provider with your company's own key. What the provider does with it is set by your agreement with them, not by us.

Where they are: Supabase is hosted in Northeast Asia. The Oracle Cloud servers and bucket are in India. GitHub's data location is not stated by us; the only thing we put there is an encrypted backup file, which GitHub cannot read.

## How long we keep it

- Your content stays while your company uses Writ.
- Daily database backups are encrypted. Backups are kept for 30 days, in the Oracle bucket and in the GitHub repository, then deleted. GitHub may hold removed files for a short time after that. A person's erased data can remain in these encrypted backups until they expire. We do not restore a backup over an erased account.
- The admin access log is kept for 12 months.

## Your rights, and leaving

- **Delete your account.** Ask the client owner of your client, or email us. Your sign-in stops at once. After 30 days your name, email, sign-in record, Ask Writ chats and invitations are erased, and your name is replaced by "Deleted user N" wherever it appears. Work you made for the company stays with the company, without your name. You can ask to cancel the deletion within the 30 days.
- **Ask for a copy, a correction or to object.** Email us. We answer within 30 days.
- **Complain.** If you are not satisfied, you can complain to the data protection authority where you live. The authority and rights that apply to you depend on where you live. We aim to follow the data protection law that applies to us.

## Security

Data travels over HTTPS. Provider keys and publishing credentials are encrypted. Company data is separated by row-level security in the database, so one company cannot read another. Backups are encrypted with a key that is not kept on the server. No system is perfectly safe. If your data is exposed we will tell the client owner in plain words, with what happened and what it affected.

## Changes

We will change the date above when this notice changes, and tell client owners about changes that matter.
