# Techsara Feedback Chain & T-Shirt Reveal

Each team passes feedback around a circle. The words written about you become three T-shirt designs, you pick one, and it is revealed in 3D. Admins run the event from a dashboard and export print files for the vendor.

Next.js, TypeScript, PostgreSQL, Prisma, Tailwind CSS and React Three Fiber, with a separate Node worker for schedules, reminders, email, design drafts and vendor ZIPs.

## Run it locally

You need Node 22 or newer. Docker and Postgres are not required.

```bash
npm install
npm run dev
```

The first run creates `.env` with a random secret, starts a private Postgres in `.data/`, applies migrations, and starts the site, worker and mail catcher.

| | |
|---|---|
| Site | http://localhost:3000 |
| Inbox for every email the app sends | http://localhost:8025 |

In a second terminal, load the demo team and get an admin link:

```bash
npm run demo:seed                  # three-person roster: Aarav, Meera, Nishtha
npm run demo:seed -- --complete    # the same, with the chain finished and designs ready to review
```

Employees sign in at `/login` with their roster email. Read the code in the local inbox. `demo:seed` refuses to run against a remote database, in production, or without the mail catcher.

To let colleagues on the same office network open it, run `npm run lan` instead of `npm run dev`. It makes a production build and prints the address to share. If the computer has several addresses, name one: `npm run lan -- 192.168.8.213`. Only the website is shared; the database and test inbox stay on your computer. The connection is plain HTTP, so use it for trials and deploy with HTTPS for the real event.

The test inbox is private on purpose: anyone who can read it can sign in as anyone. Until real email is set up, only you can see the codes. To send real codes, save the SMTP server under Email & Templates, set `MAIL_CATCHER_URL=""` in `.env`, and restart.

To use your own Postgres, set `DATABASE_URL` in `.env`.

## Checks

```bash
npm run typecheck
npm test            # rules, concurrency, email queue and export, against a real temporary database
npm run build
npm run test:e2e    # the full event in Chrome, against the production build and worker
```

The browser test saves screenshots in `tests/e2e/output`. All tests use their own databases and never touch your local data.

## Deploy to AWS EC2

These steps assume Ubuntu 24.04, a domain pointing at the instance, and security group ports 80 and 443 open. Use at least 2 GB of memory; builds need it.

1. **Database.** Create an RDS PostgreSQL 16+ instance reachable only from the EC2 security group, with automated backups on.
2. **Files.** Create an S3 bucket with Block Public Access on. Attach an IAM role to the instance using [deploy/s3-policy.json](deploy/s3-policy.json). No access keys are needed.
3. **Server.** Install Node 22+, nginx, git and certbot, then:
   ```bash
   sudo useradd -r -m -s /bin/bash techsara
   sudo mkdir -p /srv/techsara-event && sudo chown techsara /srv/techsara-event
   sudo -u techsara git clone https://github.com/parasthind-netizen/Tshirt.git /srv/techsara-event
   ```
4. **Environment.** Copy `.env.example` to `/srv/techsara-event/.env`, then `chmod 600` it. Set:
   - `DATABASE_URL` (add `?sslmode=verify-full` and the RDS CA for RDS), `APP_URL=https://your-domain`
   - `APP_SECRET`, freshly generated. Keep a copy somewhere safe: changing it signs everyone out and makes the saved SMTP credential unreadable.
   - `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_REGION`
   - `MAIL_CATCHER_URL=""`. If this is set, no real email is ever sent.
5. **Build.** As `techsara`: `npm ci && npm run db:migrate && npm run build`
6. **Services.** Copy the two `.service` files from [deploy/](deploy/) to `/etc/systemd/system/`, then `sudo systemctl enable --now techsara-web techsara-worker`. **The worker must be running** or reminders, event email, designs and exports stop.
7. **HTTPS.** Run `sudo certbot certonly --nginx -d your-domain`, install [deploy/nginx.conf](deploy/nginx.conf) with your domain, then `sudo nginx -t && sudo systemctl reload nginx`.
8. **First admin.** On the server:
   ```bash
   sudo -u techsara npm run admin:bootstrap -- --email you@techsarasolutions.com --name "Your Name"
   ```
   It prints a sign-in link that works once within 15 minutes. Use it to save the SMTP settings, after which everyone signs in with emailed codes. The same command recovers access later.

Later releases: [deploy/update.sh](deploy/update.sh), which needs sudo rights to restart the two services. Logs: `journalctl -u techsara-web -u techsara-worker -f`. Health check: `/api/health`.

## Before the real event

1. **Branding & Music**: upload the site logo, the print logo for dark and light shirts, and the music track.
2. **T-shirt Defaults**: set the three default designs, the shirt types, sizes and colours your vendor stocks, and what employees can change.
3. **Event Settings**: set the order cutoff, and the vendor’s print size and DPI.
4. **Email & Templates**: save the SMTP server and send a test.
5. **Employees**: import the roster.

Set print size and logos before approving designs. Approved artwork is frozen, so later changes apply only to new revisions.

## How it behaves

- **One turn at a time.** A database index allows only one open turn per chain, and each submission locks the chain. Reopening an earlier turn pauses the open one, which then gets a fresh deadline.
- **One 3D shirt.** The employee pages share a single 3D scene. Pages mark where the shirt should be and it moves there. Slow computers get a lower resolution, then a still shirt. People who ask for less motion get a still shirt, and devices without 3D get pictures.
- **Email pictures.** The logo from Branding & Music and the shirt pictures travel inside each email, so they show even when the site is private. With event colours other than the standard navy and ice blue, emails use a plain header instead of the stock banner.
- **Frozen artwork.** Each design revision stores its own outlined vector sheets. Cards, the confirmation, the 3D texture and vendor files are all made from those same files.
- **Default designs.** Changes apply to new designs, and to unapproved drafts if you choose Apply. Approved, released and ordered artwork never changes by itself.
- **Shirt types.** The type is recorded on the order and vendor sheet. Pictures and the 3D reveal always show a round-neck shirt.
- **Orders.** Every submission is a new order revision. Changing an exported order flags it, and the next ZIP names the revision it replaces. Once marked Ordered, only an admin can reopen it.
- **Who can read feedback.** Its author, and admins with “Can read feedback”. Each opening is logged. Designs contain excerpts, so any admin can see the printed words.
- **Email.** Codes send immediately and are never stored or logged. Event emails are queued, tried up to five times, and sent once. If a send is interrupted and the outcome is unknown, it is marked failed for an admin to retry rather than risk a duplicate.
- **Printable characters.** The built-in fonts cover Latin scripts. Emoji and other scripts are flagged and block approval; upload artwork for those.

## Where things are

| Path | What |
|---|---|
| `src/server/` | Event rules: auth, roster, chains, designs, orders, exports, email |
| `src/server/art/` | Artwork layouts, print renderer, mockups |
| `src/components/shirt/` | The shared 3D shirt, and the reveal |
| `src/app/` | Employee portal, admin dashboard, protected file routes |
| `worker/` | Background jobs |
| `scripts/build-shirt-mesh.ts` | Generates the shirt model. Run `npm run build:shirt` after changing it, then `npm run build:email-art` |

Bundled fonts use the SIL Open Font License; see `assets/fonts`.
