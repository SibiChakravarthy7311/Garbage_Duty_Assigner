# Garbage Duty Assigner

Weekly household garbage-duty rotation for a shared house.

## How duty works

- Duty weeks run **Sunday to Saturday**.
- One person is on duty for the whole week. Every day they check both bins and take out any bin that is more than half full.
- There are two bins:
  - **Garbage**: garbage, recyclables and paper all go together
  - **Organics**
- The house does not follow a curbside pickup schedule, so the app does not use HfxRecycles/ReCollect data.
- The rotation (5 people, in this order) is: Venkatraman → Sibi → Hariesh → Kabilesh → Gowri. Venkatraman's anchor week is Sun Nov 29 – Sat Dec 5, 2026.

## What it does

- stores housemates, rooms and the rotation order
- generates fixed Sunday-to-Saturday duty weeks (`SCHEDULE_SOURCE=weekly`, the default)
- assigns one active housemate to each week, round-robin, skipping inactive housemates
- sends a Telegram **duty-start message on Sunday at 12:00 PM**
- sends a Telegram **wrap-up check on Saturday at 6:00 PM** asking the admin to approve the week
- admin approval:
  - **completed**: the rotation moves to the next person
  - **missed**: the same person repeats next week
  - the next week is not assigned until the previous week is approved
- shows the current duty, next person and a 5-week rotation forecast on `/admin`

## Schedule modes

| `SCHEDULE_SOURCE` | Use |
| --- | --- |
| `weekly` (default) | Fixed Sunday–Saturday daily-duty weeks. Used at the current house. |
| `halifax` | Dormant. Halifax/ReCollect curbside pickup schedule (`HALIFAX_PLACE_ID` or `HALIFAX_IMPORT_FILE`) with pickup-day reminders, kept in case of a future move. |
| `file` | Local sample pickup schedule for development and tests. |

## Setup

1. Install dependencies:

```bash
cmd /c npm install
```

2. Copy environment values:

```bash
set APP_PORT=3000
set APP_TIMEZONE=America/Halifax
set HOUSE_ADDRESS=Your house address
set ADMIN_USERNAME=admin
set ADMIN_PASSWORD=changeme
set SCHEDULE_SOURCE=weekly
set STATE_FILE=./data/state.json
set TELEGRAM_BOT_TOKEN=
set TELEGRAM_CHAT_ID=
set HALIFAX_IMPORT_FILE=
set HALIFAX_PLACE_ID=
```

Use `weekly` for normal operation. `HALIFAX_IMPORT_FILE` and `HALIFAX_PLACE_ID` are only needed in the dormant `halifax` mode.

3. Seed the household (the 5 housemates in rotation order, with the correct person on duty for the current week):

```bash
cmd /c npm run seed
```

4. Start the API:

```bash
cmd /c npm run dev
```

5. Open the admin page:

```text
http://localhost:3000/admin
```

By default, the admin login is `admin` / `changeme` unless you override `ADMIN_USERNAME` and `ADMIN_PASSWORD`.

## Verification

Use these commands on Windows PowerShell:

```bash
cmd /c npm run check
cmd /c npm run build
cmd /c npm test
cmd /c npm run verify
```

If your local install looks broken, for example `node_modules/.bin` is missing or `npm ls` reports invalid packages, remove `node_modules` and reinstall from `package-lock.json`:

```bash
cmd /c rmdir /s /q node_modules
cmd /c npm install
```

## Free Hosting on Cloudflare

This repo now includes a Cloudflare Worker + D1 deployment path so the app can stay online for free without your PC running continuously.

### Architecture

- `src/worker.ts` serves the admin page and API
- `src/data/d1Store.ts` stores app state in Cloudflare D1
- `wrangler.toml` configures the Worker, D1 binding, and cron triggers
- `migrations/0001_init.sql` creates the D1 table

### Recommended mode

`wrangler.toml` sets `SCHEDULE_SOURCE=weekly`. In the Worker runtime, `file` mode only uses the built-in sample schedule.

### Deploy steps

1. Push the repo to GitHub.
2. Create a free Cloudflare account.
3. Use Wrangler on demand with `npx` so it does not become a project dependency:

```bash
cmd /c npx wrangler@latest --version
```

4. Create the D1 database:

```bash
cmd /c npx wrangler@latest d1 create garbage-duty-assigner
```

5. Copy the returned `database_id` into `wrangler.toml`.
6. Apply the migration remotely:

```bash
cmd /c npx wrangler@latest d1 migrations apply garbage-duty-assigner --remote
```

7. If you want to keep your current local housemates and assignment history, export the existing file-based state and import it into D1:

```bash
cmd /c npm run export:d1-seed
cmd /c npx wrangler@latest d1 execute garbage-duty-assigner --remote --file=d1-seed.sql
```

8. Set the required secrets:

```bash
cmd /c npx wrangler@latest secret put HOUSE_ADDRESS
cmd /c npx wrangler@latest secret put ADMIN_USERNAME
cmd /c npx wrangler@latest secret put ADMIN_PASSWORD
cmd /c npx wrangler@latest secret put APP_BASE_URL
```

`HALIFAX_PLACE_ID` is only required in the dormant `halifax` mode.

9. Set optional secrets when needed:

```bash
cmd /c npx wrangler@latest secret put TELEGRAM_BOT_TOKEN
cmd /c npx wrangler@latest secret put TELEGRAM_CHAT_ID
```

10. Deploy:

```bash
cmd /c npx wrangler@latest deploy
```

11. Verify:
   - `/health`
   - `/admin`

### Default Worker schedule

The Worker runs on Cloudflare cron every hour at `:05`. Each run refreshes the duty weeks, creates the current week's assignment if needed, and sends whatever is due in Halifax local time: the Sunday duty-start message from 12:00 PM, and the Saturday wrap-up check from 6:00 PM.

### Local Worker development

```bash
cmd /c npx wrangler@latest dev
```

## Hosting on Render

This repo includes a `render.yaml` Blueprint for deploying the app as a Render web service with a persistent disk.

### Deploy steps

1. Push your latest code to GitHub.
2. In Render, click `New` -> `Blueprint`.
3. Connect this repository and select the `main` branch.
4. Render will create the web service from `render.yaml`.
5. Set values for:
   - `HOUSE_ADDRESS`
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD`
   - `TELEGRAM_BOT_TOKEN` if using Telegram notifications
   - `TELEGRAM_CHAT_ID` if using Telegram notifications
   - `HALIFAX_PLACE_ID` only if switching to the dormant `halifax` mode
6. After deployment, verify:
   - `/health` returns OK
   - `/admin` loads

### Render settings

- build command: `npm install && npm run build`
- start command: `npm start`
- health check path: `/health`
- persistent disk mount: `/opt/render/project/src/data`
- state file path: `./data/state.json`
- import fallback file: `./data/halifaxImport.json`

### Environment notes

- The app supports Render's `PORT` environment variable automatically.
- `APP_BASE_URL` is optional on Render because the app falls back to `RENDER_EXTERNAL_URL`.
- `SCHEDULE_SOURCE=file` is the default in `render.yaml`. Change it to `halifax` and set `HALIFAX_PLACE_ID` if you want live Halifax data.

## API

- `GET /health`
- `GET /api/state`
- `GET /api/dashboard`
- `GET /api/admin/session`
- `POST /api/admin/login`
- `POST /api/admin/logout`
- `GET /api/housemates`
- `POST /api/housemates`
- `PATCH /api/housemates/:id`
- `POST /api/housemates/reorder`
- `GET /api/assignments`
- `POST /api/jobs/sync-schedule`
- `POST /api/jobs/run-daily-maintenance`
- `POST /api/jobs/run-weekly-duty`
- `POST /api/jobs/send-day-before-reminder`
- `POST /api/jobs/resend-weekly`
- `POST /api/jobs/send-completion-check`

## Notes

- `file` schedule mode uses local sample events and is the default MVP mode.
- `halifax` schedule mode uses live ReCollect data when `HALIFAX_PLACE_ID` is set.
- `HALIFAX_IMPORT_FILE` is a fallback import workflow when live fetch is not configured.
- When the server runs in `halifax` mode, it performs an automatic sync on startup and then every 24 hours.
- Use `data/halifaxImport.sample.json` as the template for imported official schedule data.
- The public dashboard hides private housemate contact details. Raw state and housemate APIs are admin-only.
- Telegram is the default development notifier. Messages are sent to one fixed configured `TELEGRAM_CHAT_ID`, such as your own chat or a house group.
- Without Telegram credentials, reminders are logged to the console.
- The admin page supports viewer and admin modes:
  - viewers can inspect the dashboard and run `Sync Halifax`
  - admins can approve completed or missed weeks, send reminders, edit housemates, and change rotation order
- For live hosting, file-based state is a temporary MVP choice. A hosted production deployment should move app state to a database because many cloud platforms do not guarantee durable local filesystem state across deploys/restarts.

## Moving the live deployment to a new house

1. Update the household and the rotation anchor in `src/scripts/seed.ts`.
2. Set `HOUSE_ADDRESS` and `SCHEDULE_SOURCE=weekly` in `.env`.
3. Regenerate the state and the D1 seed:

```bash
cmd /c npm run seed
cmd /c npm run export:d1-seed
```

4. Replace the live D1 state. This overwrites all housemates and assignment history:

```bash
cmd /c npx wrangler@latest d1 execute garbage-duty-assigner --remote --file=d1-seed.sql
```

5. Update the address secret and deploy:

```bash
cmd /c npx wrangler@latest secret put HOUSE_ADDRESS
cmd /c npx wrangler@latest deploy
```

The seeded current-week assignment has no duty-start message recorded yet, so the next hourly run sends this week's message once.
