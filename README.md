# MDIGITZ WhatsApp CRM

**A self-hosted WhatsApp CRM solution by MDIGITZ Soft Solutions.**

MDIGITZ WhatsApp CRM helps businesses manage customer conversations, contacts, sales pipelines, marketing campaigns, and workflow automations from a single platform.

Built for businesses that want to streamline customer communication, manage sales activities, and improve team productivity through the official WhatsApp Business Platform.

## Features

- **Shared WhatsApp Inbox** — Manage customer conversations, assign chats to team members, add notes, and track conversation status.
- **Contact Management** — Organize contacts with tags, custom fields, CSV import, and duplicate detection.
- **Sales Pipeline** — Track leads and deals using a Kanban-style board linked to customer conversations.
- **WhatsApp Broadcasts** — Send messages using approved WhatsApp templates and track delivery and read status.
- **Workflow Automation** — Automate tasks using message triggers, keywords, schedules, conditions, delays, tags, and webhooks.
- **AI Reply Assistant** — Generate suggested replies using supported AI providers.
- **AI Knowledge Base** — Answer customer questions using your business FAQs, policies, and product documentation.
- **Team Management** — Invite team members and manage permissions with owner, admin, agent, and viewer roles.
- **Analytics Dashboard** — Monitor conversation volume, response times, sales pipeline value, and team activity.
- **REST API** — Integrate the CRM with external applications and business workflows using API keys.
- **AI Assistant Integration** — Connect compatible AI tools through the Model Context Protocol (MCP).
- **Account Management** — Manage account details, profile information, and authentication settings.

## Technology Stack

- **Frontend:** Next.js, React, TypeScript, Tailwind CSS
- **Backend:** Next.js App Router and server-side functionality
- **Database:** MySQL 8.4
- **Authentication:** MySQL-backed sessions and account management
- **WhatsApp Integration:** Meta WhatsApp Cloud API
- **AI Integration:** OpenAI and Anthropic
- **Additional Services:** Persistent local uploads and application-layer account isolation

## Requirements

Before installing, ensure you have:

- Node.js and npm
- A MySQL 8.4-compatible database
- A Meta developer account with WhatsApp Business Platform access
- WhatsApp Business API credentials
- An encryption key for securely storing sensitive credentials

AI provider credentials are optional and are required only for AI-powered features.

## Installation

Clone your MDIGITZ CRM repository and install the dependencies.

```bash
git clone <your-repository-url>
cd <your-project-folder>
npm install
```

Create `.env.local` locally; this file contains private configuration and must
not be committed. For a local WAMP MySQL server, set `MYSQL_HOST=127.0.0.1`,
`MYSQL_PORT=3306`, `MYSQL_DATABASE=wcrm`, `MYSQL_USER=root`,
`MYSQL_PASSWORD` to your local MySQL password, and configure `ENCRYPTION_KEY`.
Set `OWNER_SIGNUP_ENABLED=false` to disable public account registration; this
is also the secure default when the variable is omitted. Owner/Admin invitations
remain available. Set it to `true` only when public registration is intended.

Configure WhatsApp credentials through account settings. Set the deployment
values `META_APP_ID` and `META_APP_SECRET`; each account's WABA, phone number,
access token, and verify token are configured in the app. Password reset and
email-change confirmation also require `NEXT_PUBLIC_SITE_URL` and SMTP
configuration. Set `NEXT_PUBLIC_SITE_URL=http://localhost:3000` for local
development.
See the [MySQL migration and release checklist](docs/mysql-production-migrations.md)
for the full setup and migration procedure. See the
[WCRM application guide](docs/wcrm-application-workflow.md) for role
descriptions and the end-to-end customer workflow.

MySQL password reset and email-change confirmation require `NEXT_PUBLIC_SITE_URL`, `SMTP_HOST`, `SMTP_PORT`, and `SMTP_FROM`. Set `SMTP_SECURE=true` for implicit TLS (commonly port 465); otherwise it defaults to false, and ports 587 or 25 use SMTP with STARTTLS when supported. `SMTP_USER` and `SMTP_PASSWORD` must either both be set or both be omitted for an unauthenticated relay. Apply `mysql-migrations/044_auth_action_tokens.sql` before enabling these flows. Never commit SMTP credentials.

From the project directory, install dependencies and start the development
server directly with Node.js and npm:

```powershell
cd D:\wamp64\www\wcrm-mysql-publish
npm install
npm run dev
```

Open the application at:

```text
http://localhost:3000
```

To create and run a production build locally:

```powershell
npm run build
npm run start
```

**Important:** Complete the database migrations and WhatsApp configuration before using the CRM in production.

## WhatsApp Integration

The CRM integrates with the official Meta WhatsApp Cloud API.

You will need to configure:

- Meta application credentials
- WhatsApp Business Account ID
- WhatsApp phone number ID
- Access token
- Webhook URL and verification token
- Required webhook subscriptions
- Approved message templates for outbound business-initiated messages

Your production deployment must use HTTPS for the WhatsApp webhook.

## Security

The application includes security mechanisms such as:

- Role-based access control
- Account-scoped database queries and role-based authorization
- Encrypted storage of sensitive credentials
- Scoped and revocable API keys
- Webhook signature verification
- Rate limiting and security headers

Review the configuration and security policies before deploying the application to a production environment.

## Deployment

MDIGITZ WhatsApp CRM can be deployed on a compatible Node.js hosting platform or VPS.
For MySQL provisioning, upgrade order, backup verification, and rollback
guidance, follow the [MySQL migration and release checklist](docs/mysql-production-migrations.md).

For production deployment:

1. Configure the production environment variables.
2. Apply the required database migrations.
3. Build the application.
4. Start the production server using the configured hosting environment.
5. Configure the production domain and HTTPS.
6. Set up the WhatsApp webhook and verify its connection.
7. Test authentication, messaging, permissions, and background workflows.

Build the application with:

```bash
npm run build
```

Use the deployment process supported by your hosting provider.

## Customization

The CRM can be customized by MDIGITZ Soft Solutions to suit different business requirements, including:

- Custom branding and company identity
- Business-specific contact fields
- Sales workflows and pipeline stages
- WhatsApp messaging workflows
- External API integrations
- Additional reports and dashboards
- Custom AI assistants and knowledge bases

## Developed and Customized By

**MDIGITZ Soft Solutions**

Software Development | Web Applications | Mobile Applications | Digital Solutions

MDIGITZ Soft Solutions provides software development, business automation, and custom application solutions for businesses.

## License and Attribution

This project is customized for MDIGITZ Soft Solutions.

The original MIT license and applicable copyright notices must be retained in accordance with the license terms.

**Product branding:** MDIGITZ Soft Solutions
**Customized CRM:** MDIGITZ WhatsApp CRM
