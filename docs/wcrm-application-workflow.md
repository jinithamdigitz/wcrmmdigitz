# WCRM application guide

WCRM is a self-hosted customer relationship manager for teams using the
WhatsApp Business Platform. It combines contact records, a shared inbox,
sales pipelines, approved-template broadcasts, automations, flows, and
optional AI assistance. Application data is stored in MySQL; uploaded media
is stored on the application filesystem under `public/uploads`. Preserve
that directory when moving or backing up the application.

## Accounts, authentication, and roles

Public account registration is disabled by default. Set
`OWNER_SIGNUP_ENABLED=true` to allow anyone to create a new account; otherwise,
new members must use a valid Owner/Admin invitation. Existing users can still
sign in, manage their own profile and password, use password reset, and manage
active sessions. Successful sign-in creates a server-validated MySQL session
cookie.
Password reset and email-change confirmation require the configured SMTP
relay and public application URL.

Account membership roles, from least to most privileged:

- **Viewer** — read-only role. It can view account data; it cannot perform
  actions requiring agent-level authorization.
- **Agent** — operational role for work such as handling conversations,
  contacts, deals, broadcasts, automations, and flows.
- **Admin** — agent-level work plus account-wide settings and team
  administration.
- **Owner** — admin-level work plus account ownership transfer.

The API enforces authorization per route. A feature's exact permitted
operations are determined by its route guards; do not infer permissions
solely from a hidden or disabled UI control.

## Main working sequence

1. **Sign in and configure the account.** An owner/admin configures the
   account profile, team members, roles, tags, custom fields, pipeline
   stages, WhatsApp connection, and optional AI providers.
2. **Bring in customer records.** Add contacts individually or import a CSV.
   Add tags and custom-field values to organize and qualify records. Search,
   inspect, and update contact details as the relationship develops.
3. **Handle conversations.** Connect an account's WhatsApp Business details
   and webhook. Inbound webhook events create or update contacts,
   conversations, and messages. Agents work from the shared inbox, update
   conversation state, add internal notes, and reply using supported message
   types, quick replies, or approved templates.
4. **Track sales.** Create a deal linked to a contact, assign it to a
   pipeline stage, and move it across stages as the opportunity progresses.
   Deal values and stage changes feed the pipeline view and dashboard
   summaries.
5. **Follow up consistently.** Use automations for configured triggers and
   actions, or build a flow visually from its trigger and nodes. Review
   execution logs/runs to diagnose work. Scheduled execution requires the
   deployment's cron configuration.
6. **Measure and improve.** Use dashboard statistics, conversation history,
   broadcast delivery results, automation logs, and flow runs to review
   activity. Optional AI reply assistance and knowledge retrieval require
   provider credentials.

## First-run workflow

Use this sequence to bring up a new local or test account without contacting
customers:

1. Start the application with its MySQL settings configured. Public signup is
   disabled unless `OWNER_SIGNUP_ENABLED=true`; for a closed deployment, an
   Owner/Admin should invite users from **Settings → Members**. For initial
   setup, temporarily enable signup if needed, create the first account, then
   disable it again. Existing users can always sign in at `/login`. Confirm the
   dashboard loads after sign-in.
2. In **Settings**, complete the account profile and review team members and
   roles. Configure tags, custom fields, quick replies, and pipeline stages
   before importing records if the team needs those values from the start.
3. In **Contacts**, create one clearly marked test contact or import a
   reviewed CSV. Search for it, open it, update a field, and confirm the
   change remains after refreshing. Avoid production customer data in a test
   environment.
4. In **Pipelines**, create a test deal linked to that contact, assign its
   pipeline and stage, then move it to another stage. Confirm the board and
   dashboard reflect the saved deal.
5. To test the inbox without a live Meta account, use existing local test
   fixtures or a designated non-production Meta test number. Live inbound
   messages, outbound replies, media retrieval, and delivery updates require
   a configured webhook and valid Meta credentials.
6. Configure and verify a WhatsApp template with Meta before using it in a
   broadcast. Test only with an explicitly designated test audience and
   approved template; never use real customers as a smoke test.
7. Create an automation or a blank flow draft, save and review its steps,
   then inspect logs/runs after a supported test trigger. External send
   actions and scheduled/delayed work require the corresponding integration
   and cron configuration.
8. Review **Notifications**, dashboard summaries, conversation history,
   deal stages, and automation/flow logs. Use **Settings** to revoke test
   sessions or remove disposable test records when finished.

## Modules

### Dashboard

The dashboard presents account activity and sales/conversation summaries
from MySQL. It is an overview; it does not replace the source records in the
contacts, inbox, or pipeline modules.

### Contacts

Contacts can be created, viewed, edited, searched, imported, and deleted.
Tags, custom fields, and their values can be managed from contact and settings
surfaces. Deleting a contact transactionally unlinks it from retained flow-run
history. Deduplication uses the account-scoped identity fields available in
the schema; review duplicate candidates before merging or removing records.
New contacts added manually, through CSV import or the contacts API receive a
deal in the account's default pipeline at **New Lead**. An inbound WhatsApp
message also creates that deal when the contact has no existing deal. Repeated
messages reuse the existing deal and do not move it from its current stage.

### Inbox

The inbox organizes WhatsApp conversations and message history. Agents can
reply, change conversation status/assignment where available, use quick
replies and templates, react to supported messages, and view linked contact
details. Inbound webhook processing and outbound delivery require a working
Meta configuration. No real send should be used as a deployment smoke test.

### Pipelines and deals

Pipelines contain ordered stages. Deals are account-scoped and can be linked
to contacts and moved between stages. The board and dashboard derive their
totals from the saved deal and stage relationships. The default pipeline uses
the oldest account pipeline; if none exists, the application creates a
**Sales Pipeline** with its standard stages. Automatically created leads use
the **New Lead** stage and link to the contact and available conversation.

### Templates and broadcasts

Templates are managed and submitted/synchronized with Meta through the
WhatsApp settings surfaces. Business-initiated outbound broadcasts require
templates approved by Meta. The broadcast wizard selects a template and
audience, applies personalization, and configures sending/scheduling. Delivery
and read states depend on Meta webhook status events. Do not send a broadcast
to real customers during testing.

### Automations

Automations are configured as trigger/step workflows. The application stores
the automation, steps, pending work, and execution logs in MySQL. Scheduled
or delayed work requires the configured automation cron endpoint/secret.
External actions such as WhatsApp sends or webhook delivery also require
their destination configuration.

### Flows

Flows are visual workflows with a trigger, nodes, and edges. A flow can be
created as a blank draft or from an available template, edited, validated,
and activated. Supported trigger types include keyword, first inbound
message, and manual. Run history is available for troubleshooting. A flow's
send nodes require a valid WhatsApp connection; external effects are not
verified merely by saving or activating a flow.

### Notifications

Notifications are scoped to the account and user and can be reviewed and
marked read. Assignment-related notification behavior is application-side;
browser notification display additionally depends on browser permission.

### AI assistant and knowledge

AI settings accept supported provider configuration and keep credentials
encrypted in MySQL. Agents can use configured draft/reply assistance.
Knowledge documents can be created and indexed for retrieval. Provider
requests are external and require valid provider credentials; embedding or
semantic behavior depends on the configured provider and implementation.
Without credentials, configuration and saved records do not prove an AI
request succeeds.

### Settings and team

Settings include personal profile/password/session controls; account members
and invitations; account identity; WhatsApp configuration; message templates;
tags and custom fields; quick replies; API keys; browser notifications; and
optional AI configuration/knowledge. Account-wide settings and member
administration require admin-level authorization. Ownership transfer is
owner-only.

### Files and media

Uploaded files are written to local application storage, not to an external
object-storage service. The generic storage API checks account/user path
ownership, but objects under `public/uploads` can also be requested directly
as static files. Back up that directory separately; database backups do not
include uploaded files. New WhatsApp template-header samples are stored
separately under `private-uploads/template-media` (outside Next.js public
assets), so back up that directory as well. Their HTTPS URLs are signed
capabilities scoped to one account-owned sample and remain valid until the
object is removed or `ENCRYPTION_KEY` changes. Do not share or log them outside
the intended Meta template workflow.

## External configuration

Required MySQL settings are `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`,
`MYSQL_USER`, and `MYSQL_PASSWORD`. Set `ENCRYPTION_KEY` for encrypted
WhatsApp/AI credentials. Template-header media uploads also require
`NEXT_PUBLIC_SITE_URL` to be configured as the instance's public HTTPS URL.
Never commit `.env.local` or credential values.

Depending on enabled features, also configure:

- **Meta WhatsApp:** deployment `META_APP_ID`/`META_APP_SECRET`, account
  WhatsApp Business Account ID, phone number ID, access token, verify token,
  webhook URL/subscriptions, and approved templates. Production webhooks need
  HTTPS.
- **Email:** `NEXT_PUBLIC_SITE_URL`, `SMTP_HOST`, `SMTP_PORT`, and
  `SMTP_FROM`; configure SMTP authentication only as required by the relay.
- **AI:** provider API keys configured through account settings; do not use
  production customer content for unapproved tests.
- **Scheduled work:** GitHub Actions repository variable `CRON_BASE_URL` and
  secret `AUTOMATION_CRON_SECRET`, matching the runtime secret. Verify the
  deployed workflow's endpoint before enabling it.

## Operator validation boundaries

Automated tests and local API checks are useful but do not prove live Meta,
SMTP, or AI service connectivity. Use disposable accounts and records for
CRUD tests, verify account isolation, and use mocked or explicitly designated
test destinations for external effects. Follow the
[MySQL migration and release checklist](./mysql-production-migrations.md)
before changing an existing database.

At the time this guide was prepared, local application/build and automated
test checks are available, but live WhatsApp, SMTP, AI-provider, and scheduled
cron execution still require environment-specific credentials and verification.
