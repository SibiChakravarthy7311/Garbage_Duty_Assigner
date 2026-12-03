# Going live at 5229 Tobin Street

This is the checklist for moving the live app (the Cloudflare Worker and its D1 database) from the old house to the Tobin Street weekly rotation.

**Live URL:** https://garbage-duty-assigner.rockzccp.workers.dev (admin page: `/admin`)

## Progress

The app went live on Dec 3, 2026.

- [x] **Step 1, sign in:** done on Dec 3, 2026.
- [x] **Step 2, backup:** `backup-before-move.sql` was taken on **2026-12-03 at 10:54 AM Halifax time** and holds the old 7-person household. Use this time for a rollback.
- [x] **Step 3:** the house address secret is updated.
- [x] **Step 4:** the new household is loaded into D1.
- [x] **Step 5:** the code is merged to `main`, pushed and deployed.
- [x] **Step 6, checks:**
  - `/health` returns `{"ok":true}`.
  - The live dashboard is in weekly mode and shows the five housemates.
  - Gowri is on duty Nov 29 – Dec 5.
  - The upcoming rotation is Kabilesh, Venkatraman, Sibi, Hariesh. This was the original order.
- [x] Gowri's "Garbage Duty This Week" message was sent on Dec 3 at 11:05 AM Halifax time.
- [x] **Rotation changed on the live app (Dec 3):** Venkatraman → Sibi → Hariesh → Kabilesh → Gowri, with **Venkatraman on duty this week** instead of Gowri. The cycle was reset to Venkatraman and his duty message was sent at 12:34 PM Halifax time.
- [ ] **Saturday Dec 5, after 6 PM:** approve Venkatraman's week in `/admin` so that Sibi's week starts on Sunday.

## What you get after go-live

- **Rotation order:** Venkatraman → Sibi → Hariesh → Kabilesh → Gowri, then back to Venkatraman.
- **Duty week:** Sunday to Saturday. The person on duty checks the garbage and organics bins every day and empties any bin that is more than half full.
- **Bins:**
  - Garbage, recyclables and paper all go in the garbage bin.
  - Organics have their own bin.
- **Messages:** two Telegram messages per week.
  - **Sunday, around noon:** "Garbage Duty This Week" names the person on duty and lists the daily checklist.
  - **Saturday, 6 PM:** a wrap-up asks the admin to approve the week as completed or missed.
- **Missed weeks:** a week approved as missed means the same person repeats it.

| Week                                   | On duty     |
| -------------------------------------- | ----------- |
| Sun Nov 29 – Sat Dec 5, 2026 (current) | Venkatraman |
| Dec 6 – Dec 12                         | Sibi        |
| Dec 13 – Dec 19                        | Hariesh     |
| Dec 20 – Dec 26                        | Kabilesh    |
| Dec 27 – Jan 2, 2027                   | Gowri       |

## Before you start

- Run every command from the project folder in PowerShell.
- Make sure the local checks pass:

  ```powershell
  git checkout move-to-tobin-street
  cmd /c npm run verify
  ```

  The result should be 25 passing tests and 0 failures.

- **If today is Sunday Dec 6 or later,** `d1-seed.sql` is out of date: it still has Venkatraman's Nov 29 week as the current one. Regenerate it first, because the seed script works out who is on duty from today's date:

  ```powershell
  cmd /c npm run seed
  cmd /c npm run export:d1-seed
  ```

## Steps

Do the steps in this order. The new data must be loaded **before** the new code is deployed:

- If the old code briefly runs against the new data, it fails harmlessly.
- If the new code runs against the old data, it could message the wrong person.

### 1. Sign in to Cloudflare

```powershell
cmd /c npx wrangler@latest whoami
```

If this says you are not logged in, run `cmd /c npx wrangler@latest login`.

You may see a warning that Wrangler is missing some OAuth scopes, such as `k2`, `billing` or `challenge-widgets`. You can ignore it. This app only needs `d1 (write)`, `workers (write)` and `workers_scripts (write)`, and those are already granted. If you want the warning gone, run `wrangler login` again.

### 2. Back up the live database

```powershell
cmd /c npx wrangler@latest d1 export garbage-duty-assigner --remote --output=backup-before-move.sql
```

Keep `backup-before-move.sql` somewhere safe. It contains phone numbers, so `.gitignore` already keeps `backup-*.sql` files out of git. Write down the time you took the backup, because a rollback needs it.

### 3. Update the house address secret

```powershell
cmd /c npx wrangler@latest secret put HOUSE_ADDRESS
```

When it prompts, enter:

```
5229 Tobin Street, Halifax, NS, Canada
```

If Wrangler asks whether to create a new Worker, the Worker name is wrong. Answer **no** and check that `name = "garbage-duty-assigner"` is set in `wrangler.toml`.

### 4. Load the new household into D1

This **replaces** all housemates and the whole assignment history in the live database.

```powershell
cmd /c npx wrangler@latest d1 execute garbage-duty-assigner --remote --file=d1-seed.sql
```

When Wrangler asks you to confirm, answer **yes**. The command should report 1 query run and 1 row written.

To check what was loaded (the result should mention Venkatraman):

```powershell
cmd /c npx wrangler@latest d1 execute garbage-duty-assigner --remote --command="SELECT updated_at, substr(value, 1, 300) FROM app_state"
```

Go straight on to step 5. Until the new code is deployed, the old code can't read the new data and skips its hourly run. That does no harm, but nobody gets a message.

### 5. Deploy the new code

First, commit this guide and the `.gitignore` change on the branch. Check `git status` beforehand and make sure `backup-before-move.sql` is **not** listed.

```powershell
git checkout move-to-tobin-street
git add GO_LIVE.md .gitignore
git commit -m "Add go-live guide and ignore database backups"
```

Then merge and push:

```powershell
git checkout main
git merge --ff-only move-to-tobin-street
git push origin main
```

If Cloudflare builds automatically from GitHub, the push is enough. Otherwise, deploy by hand:

```powershell
cmd /c npx wrangler@latest deploy
```

`SCHEDULE_SOURCE = "weekly"` is already set in `wrangler.toml`, so it deploys with the code.

### 6. Check that it is live

1. Open `https://garbage-duty-assigner.rockzccp.workers.dev/health`. It should respond OK.
2. Open `https://garbage-duty-assigner.rockzccp.workers.dev/admin` and check:
   - The header reads **Household Garbage Rotation**.
   - **This Week's Duty** shows **Venkatraman** with the dates Sun, Nov 29 – Sat, Dec 5.
   - **Upcoming Rotation** lists Venkatraman, Sibi, Hariesh, Kabilesh and Gowri in that order.
3. Within about an hour, the hourly job (it runs at 5 minutes past each hour) sends **one** "Garbage Duty This Week" message for Venkatraman to the Telegram group. If you don't want to wait, sign in to `/admin` and click **Run Maintenance**.

## Every week after go-live

1. **Saturday, 6 PM.** The wrap-up message arrives in Telegram.
2. **Saturday night.** Sign in to `/admin` and choose one of:
   - **Approve Week As Completed:** the rotation moves on to the next person.
   - **Approve Week As Missed:** the same person repeats next week.
3. **Sunday, around noon.** The next person's duty message goes out automatically.

> **Important:** the next week is only assigned after you approve the current one. If no approval is given, there is no Sunday message. If you approve late, the next week is assigned on the following hourly run.

## Changing the rotation order

The rotation follows the order of the housemate list in `/admin`. Changing the order there takes effect straight away and doesn't touch the current week.

To change the order:

1. Open https://garbage-duty-assigner.rockzccp.workers.dev/admin and sign in.
2. In the housemates list, use **Move Up** and **Move Down** until the list is in the order you want.
3. Check **Upcoming Rotation**.

Reordering the list doesn't change who is on duty this week. To change this week's person as well, use **Reset Cycle** and choose them. The next hourly run then sends their duty message.

> **Do not re-run `d1-seed.sql` against the live database to change the order.** It would replace the live data, wipe the record that this week's message was already sent, and send that message again.

## Common admin tasks

| Situation                                                | What to do in `/admin`                                                                         |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Someone moves out or in                                  | Edit the housemates (deactivate, add, reorder). The rotation follows the active list in order. |
| The rotation is out of sync with who is actually on duty | Use **Reset Cycle** and choose who is on duty this week. This wipes assignment history.        |
| The Sunday message went missing                          | Click **Resend Weekly Message**.                                                               |
| The wrap-up should go out early                          | Click **Send Saturday Wrap-Up**. Approval still only opens Saturday at 6 PM.                   |

## If something goes wrong (rollback)

1. Put the old code back: on `main`, `git revert` the two Tobin Street commits, then push, or deploy by hand as in step 5.
2. Put the old data back with D1 Time Travel, using the time you wrote down in step 2:

   ```powershell
   cmd /c npx wrangler@latest d1 time-travel restore garbage-duty-assigner --timestamp=2026-12-03T10:54:00-04:00
   ```

   This timestamp is when the backup was taken in step 2.

3. If the old house address is needed again, set `HOUSE_ADDRESS` back with `wrangler secret put HOUSE_ADDRESS`.

`backup-before-move.sql` is a second copy of the old data in case Time Travel is unavailable.

## Not needed any more

- The HFX Recycles app, the Halifax place ID and the "day-before" curbside reminder. The Halifax code is still in the project, unused, and can be turned back on with `SCHEDULE_SOURCE = "halifax"` if it is ever needed.
- Telegram bot settings: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` stay the same, so you don't need to touch them.
