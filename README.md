# Techsara Feedback Chain & T-Shirt Reveal

Teammates write feedback about each other, either one after another round a circle, or all at once to teammates they choose. The words written about you become three T-shirt designs, you pick one, and it is revealed in 3D. Admins run the event from a dashboard and export print files for the vendor.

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
npm run test:e2e    # the full event in Chrome, against the production build and worker. Add “-- --open” for only the second way to give feedback
```

The browser test saves screenshots in `tests/e2e/output`. All tests use their own databases and never touch your local data.

## Deploy

Production runs at **https://event.techsarasolutions.com** on an AWS EC2 t4g.large (Amazon Linux 2023, arm64) with Docker Compose. HTTPS is handled by a Cloudflare Tunnel, so the server opens no inbound ports.

| Service | What |
|---|---|
| `db` | PostgreSQL 18, data in the `event_pgdata` volume |
| `migrate` | Runs `prisma migrate deploy`, then exits |
| `web` | `next start` on port 3000 (inside the Docker network only). Two copies, one per core; a server with less than 3.5 GB of memory gets one |
| `worker` | Background jobs. **Must be running** or reminders, email, designs and exports stop |
| `cloudflared` | Tunnel `event`; Cloudflare forwards `event.techsarasolutions.com` to `http://web:3000` |

Uploads (logos, music, artwork, ZIPs) are stored in the `event_storage` volume.

### CI/CD

[.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml) runs on every push and PR: typecheck, tests, build. On `main` it also builds an arm64 image, pushes it to `ghcr.io/parasthind-netizen/tshirt`, then deploys it over SSH with [deploy/remote-deploy.sh](deploy/remote-deploy.sh). The deploy backs up the database (keeping the last 10 backups in `/opt/event/backups`), migrates, starts the new release and waits for `/api/health`. If the new release is not healthy, it rolls back to the previous image. The run’s summary page shows the server’s cores, memory and free disk.

Repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `EC2_HOST` | the instance's public IP (attach an Elastic IP so it never changes) |
| `EC2_USER` | `ec2-user` |
| `EC2_SSH_KEY` | the full contents of the instance's `.pem` key |

### Server

Everything lives in `/opt/event`: `docker-compose.yml` and `remote-deploy.sh` (both uploaded by CI), `.current-image`, `backups/`, and `.env` (mode 600, never in git):

```bash
DOMAIN=event.techsarasolutions.com
POSTGRES_PASSWORD=...   # random
APP_SECRET=...          # 48 random bytes. Keep a copy: changing it signs everyone out and makes the saved SMTP credential unreadable
TUNNEL_TOKEN=...        # from Cloudflare Zero Trust -> Networks -> Tunnels -> event
```

In Cloudflare, the tunnel needs a public hostname: `event.techsarasolutions.com`, service `HTTP`, URL `web:3000`.

Common commands on the server:

```bash
cd /opt/event
alias dc='sudo IMAGE=$(cat .current-image) docker compose --env-file .env'
dc ps                                   # status
dc logs -f web worker                   # logs
dc exec web npm run admin:bootstrap -- --email you@techsarasolutions.com --name "Your Name"   # first admin / recover access
bash remote-deploy.sh ghcr.io/parasthind-netizen/tshirt:sha-abc1234                          # deploy or roll back to a given build
dc exec -T db pg_restore -U techsara -d techsara_event --clean < backups/db-<stamp>.dump      # restore a backup
```

`admin:bootstrap` prints a sign-in link that works once within 15 minutes. Use it to save the SMTP settings, after which everyone signs in with emailed codes.

**Admin setup code.** Until email works, the sign-in page also offers “Use the admin setup code”. The first person to use it becomes the first admin; after that it only works with an existing admin’s email. It switches itself off the first time anyone signs in with an emailed code. Only its hash is in the repository. `npm run admin:setup-code` makes a new one, and `ADMIN_SETUP_CODE_HASH=off` in the server’s `.env` disables it.

For S3 file storage instead of the local volume, attach an instance role with [deploy/s3-policy.json](deploy/s3-policy.json) and set `STORAGE_DRIVER=s3`, `S3_BUCKET` and `S3_REGION` in the compose file.

## Before the real event

1. **Branding & Music**: upload the site logo, the print logo for dark and light shirts, and the music track. The company name shows beside the logo; switch that off if the logo already spells it out. The greeting of the doll on the welcome screen is edited here too. **T-shirt on the website** moves the logo and name on the 3D shirt of the site and picks the colours it changes through; it does not change printing.
2. **T-shirt Defaults**: set the three default designs, the shirt types, sizes and colours your vendor stocks, and what employees can change, including photos.
3. **Event Settings**: set the order cutoff, and the vendor’s print size and DPI.
4. **Email & Templates**: save the SMTP server and send a test.
5. **Employees**: import the roster.
6. **Event Settings, How feedback is given**: choose between feedback chains and “Everyone picks teammates”. For the second, save a Claude API key there too.
7. **Feedback Chains**: chains start by themselves. Choose a date after which teams stop waiting for people who have not registered, or leave it empty.

Set print size and logos before approving designs. Approved artwork is frozen, so later changes apply only to new revisions.

## How it behaves

- **Live pages.** Open pages update within a second or two of a change. A database trigger on the activity log announces every change when it commits, `/api/live` passes the notice on to the pages it concerns (employees: themselves, their team and event settings; admins: everything), and the page fetches itself again. The notice never says what changed. Anything typed or selected stays, and the reveal is left alone while it plays. Record new kinds of changes with `log()` and they are announced too.
- **Automatic chains.** With “Start chains automatically” on (the default), a team’s chain starts within seconds of its last member registering, in a random order. Nothing starts before the event’s start date or after its end. A draft starts the same way, in its saved order, when the last person in it registers; a draft made when everyone had already registered waits for the admin. Two or more people who join late or start over get a chain of their own, and one person alone gets a chain with one teammate. Cancelling a chain holds that team back until an admin sets up a new chain, lets it start by itself again, or re-enrolls someone in it. Until the chain starts, people who have registered see their team’s circle, with who has registered and who is still missing. Someone who never registers holds up their team until the date under Feedback Chains, or until their account is disabled.
- **Everyone picks teammates.** The other method, chosen under Event Settings. Everybody writes to at least three teammates (the number can be changed; in a smaller team it is everybody else), in any order and all at the same time. Until enough have written, a person sees only how many letters have arrived. Then they see who wrote and what. A T-shirt is made once someone has both written and heard enough. The list of teammates starts with those who need it most, in an order that gives everybody enough when people follow it; if someone is left short, others are asked by email. Disabled accounts are not waited for, and after the closing date one letter is enough. When the method is switched, running chains finish and no new ones start. The rules are in `src/server/notes.ts`.
- **Words by Claude.** With an API key saved under Event Settings, Claude (`claude-opus-5-5`) turns what several teammates wrote into three ideas, each a symbol, a title, a line and a sentence, one for each design. Names, email addresses and phone numbers are replaced before the text leaves the server. If Claude cannot be reached, the worker tries three times over a few minutes and then uses built-in lines, chosen by matching words; the settings page says so and can have them written again. The 42 symbols come from Lucide (ISC licence) and are printed in both ink colours. Feedback chains do not use Claude.
- **One turn at a time.** A database index allows only one open turn per chain, and each submission locks the chain. Reopening an earlier turn pauses the open one, which then gets a fresh deadline.
- **One 3D shirt.** The employee pages share a single 3D scene. Pages mark where the shirt should be and it moves there. Slow computers get a lower resolution, then a still shirt. People who ask for less motion get a still shirt, and devices without 3D get pictures.
- **Codes.** Sign-in codes are sent while the person waits, over at most four open connections per copy of the website. When many people ask together they wait in line for a few seconds, and a code that the mail server refuses for the moment is tried again twice.
- **Email pictures.** The logo from Branding & Music and the shirt pictures travel inside each email, so they show even when the site is private. With event colours other than the standard navy and ice blue, emails use a plain header instead of the stock banner.
- **Frozen artwork.** Each design revision stores its own outlined vector sheets. Cards, the confirmation, the 3D texture and vendor files are all made from those same files.
- **Design pictures.** The worker draws the pictures of each person’s three designs before it releases them, then the same designs in every other colour on offer. The website only draws one that is missing, three at a time, so a whole company can open their designs together.
- **Automatic release.** With “Send designs to employees automatically” on (the default), a finished team gets its designs and an email within seconds, and nobody checks the words first. Sets with a print problem wait under Designs. Turn it off to approve and release by hand.
- **Starting someone over.** Re-enroll removes a person’s account, designs and order, and they register again. Delete also takes them off the roster. A running chain they are in is cancelled for the team. Teammates keep designs made from words that person wrote, so those words stay until nobody’s shirt depends on them. A chain that everybody has left is removed completely.
- **The doll's entrance.** After signing in, people see her house with the door shut until the page, the 3D shirt and her voice have loaded. They knock, and she comes out, runs to the middle, speaks, then runs to the left while the page comes into focus. Browsers allow sound only after a tap, and the knock is that tap. A reload shows her again until the person presses Enter event; after that she stays away on that device until the next sign-in. Muting the music does not mute her. If her voice cannot be played, her words are shown instead, and people who asked their device for less motion skip the knock and the run.
- **The doll's voice.** The worker records each greeting once with the open-source Kokoro speech model (Apache-2.0), on this server, so no name is sent to a speech service. Recordings are made ahead for the whole roster, a few at a time, at low priority and never while designs or print files are being made; each takes a few seconds on a laptop and longer on a small server, and the model needs about 350 MB of memory while it runs. Until someone's own recording is ready they hear the greeting without their name. The standard greeting comes recorded with the image, so she can always speak while its words are unchanged. Branding & Music and Employees show how many recordings are done, and `/api/health?voice` says `ready`, `recording`, `problem` or `off`. For local use run `npm run voice:model` once. Names that are pronounced wrongly can be added to `KNOWN` in `src/server/name-sounds.ts`. A first name from the roster written in the greeting itself, such as “It's Priya's birthday”, is said the same way. A blank line in the greeting starts a second paragraph, which is recorded once for everybody, so only the first one is recorded per person: keep the name there.
- **Default designs.** One front for everyone (logo with company name, logo, text or artwork) and three backs. Without a print logo the site logo is used, and on shirts where it would not show, its shape is printed in one colour. Changes apply to new designs, and to everyone who has not ordered yet if you choose to. Ordered shirts never change by themselves.
- **Photos.** With their feedback, in a chain or to chosen teammates, people can send a photo (JPEG, PNG or WebP, up to 20 MB) instead of words, or as well. It counts like a note. Each photo someone receives becomes a choice of its own next to their three designs, called “Photo from Asha” for them and design 5 or later, “Photo from a teammate”, on the admin side; the three designs then use built-in words if nobody wrote any. Photos are turned upright, stripped of camera and location details, made at most 3,600 pixels on the long side, and fitted inside the back's print-safe area; the front stays the same. The sender, the person it is about once they can read their letters, and admins who may read feedback can see it; vendor files call it `PHOTO`. Under T-shirt Defaults admins can switch photos off, and separately let employees upload a photo of their own as well (design 4, off unless switched on). A changed photo replaces the choice at once, and a removed one takes it away. Photos that neither feedback nor a design uses any more are deleted after a day. The rules are in `src/server/photos.ts`, `src/server/photo-file.ts` and `syncPhotoDesigns` in `src/server/designs.ts`.
- **A teammate's words.** Where everyone picks teammates, an employee can choose one teammate who wrote to them and print that teammate's words on the back exactly as written, signed with the teammate's first name (design 99, “A teammate’s words”, `WORDS` in vendor files). Long notes are set smaller, down to what still reads on a shirt. If the teammate changes the words, the design follows; if they take them away, it goes. Writers are told their words may be printed this way. In a chain it is not offered, as feedback there stays with its writer and the reviewers. Admins can switch it off under T-shirt Defaults.
- **A design of their own.** If no design suits them, employees can make one under My T-shirt: a main line, a smaller line and a style, or an image with their words under it. A live picture shows the shirt as it will print. The front logo, the print colours (those of the first default design) and the lettering are fixed; only the words and the image are theirs. It is design 98, “Own design” on the admin side and `OWN` in vendor files, needs no approval, and can be changed or removed until they order. Admins can remove one from the employee's page, or switch the option off under T-shirt Defaults. An uploaded image is checked against the person who uploaded it, so nobody can use another's.
- **Site colours.** Branding & Music offers ready-made colour pairs, among them Royal purple, Orchid and Purple and gold, one taken from the main colour of the logo, or any background and accent. Text colours, the doll's clothes, her door and the emails follow them. A background too light for the text, or an accent too close to the background for buttons, is refused.
- **Shirt types.** The type is recorded on the order and vendor sheet. Pictures and the 3D reveal always show a round-neck shirt.
- **Orders.** Every submission is a new order revision. Changing an exported order flags it, and the next ZIP names the revision it replaces. Once marked Ordered, only an admin can reopen it.
- **Changing feedback.** Whoever gave feedback, words or a photo, in a chain or to chosen teammates, can change it until the person it is about submits their T-shirt for printing, because the words and pictures on that shirt no longer change after that, and until the event ends. A change keeps the turn submitted and a note in its place. If the person it is about already has designs, they are made again from the new words (by Claude where it is used), and where designs go out by themselves they see the new ones at once. The activity log records each change without the words. The rules are in `src/server/edits.ts`.
- **Who can read feedback.** Its author, and admins with “Can read feedback”. Where everyone picks teammates, also the person it is about, once enough teammates have written; the form says so. Each opening is logged. Designs contain excerpts, so any admin can see the printed words.
- **Automatic emails.** Every step sends one: registration, turn opened or time to write, reminders, circle complete or feedback ready to read, T-shirt released, reminders before the order cutoff, order received, and shirt arrived. The invitation to register goes out at the event start, and only after you switch it on, because it reaches everyone on the roster.
- **Email.** Codes send immediately and are never stored or logged. Event emails are queued, tried up to five times, and sent once. If a send is interrupted and the outcome is unknown, it is marked failed for an admin to retry rather than risk a duplicate.
- **Printable characters.** The built-in fonts cover Latin scripts. Emoji and other scripts are flagged and block approval; upload artwork for those.

## Where things are

| Path | What |
|---|---|
| `src/server/` | Event rules: auth, roster, chains, notes to chosen teammates, words, designs, orders, exports, email |
| `src/server/art/` | Artwork layouts, print renderer, mockups |
| `src/components/shirt/` | The shared 3D shirt, and the reveal |
| `src/app/` | Employee portal, admin dashboard, protected file routes |
| `worker/` | Background jobs |
| `scripts/build-shirt-mesh.ts` | Generates the shirt model. Run `npm run build:shirt` after changing it, then `npm run build:email-art` |

Bundled fonts use the SIL Open Font License; see `assets/fonts`. The printed symbols are from [Lucide](https://lucide.dev) (ISC).
