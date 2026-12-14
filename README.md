# Work for Hire

If you need a job done that does not need professional work, post it on this website and someone will do it for you.

**Team Name:** Ultimate Duo  
**Students:** Md Emran Hossen, Ahmed Hossen

---

## What the site does

There are three kinds of users:

| Role | What they can do |
| --- | --- |
| **Poster** | Posts a job (title, details, pay, place, date, time, up to 3 photos), picks one worker, marks the job completed and paid |
| **Worker** | Browses approved jobs, opts in to the ones they like, sees their earnings |
| **Admin** | Approves or rejects every new job (a reason is needed for a rejection), manages categories, prints a report |

Everyone can register, log in and log out. Payment happens in person; the site only records that the job is done.

**Life of a job:** posted (pending) → approved or rejected by admin → worker chosen (assigned) → completed.

## What you need

- **Node.js 22.13 or newer** (download from https://nodejs.org)
- Nothing else. There are no packages to install.

## How to run it

1. Unzip the project and open a terminal in the `workhub` folder.
2. Start the site:

   ```
   npm start
   ```

3. Open **http://localhost:3000** in your browser.
4. To stop the site, press `Ctrl + C` in the terminal.

The database is created automatically the first time you start. It starts with the demo accounts and categories, but **no jobs**.

### Add example jobs (optional)

To fill the site with 8 example jobs, stop the site and run:

```
npm run demo
```

Then start it again with `npm start`.

### Start from zero again

Stop the site, delete `database/workhub.db` and the photos in the `uploads/` folder, then start again.

## Demo accounts

| Role | E-mail | Password |
| --- | --- | --- |
| Admin | admin@workhub.local | Admin123! |
| Poster | poster@workhub.local | Poster123! |
| Poster | greta@workhub.local | Poster123! |
| Worker | worker@workhub.local | Worker123! |
| Worker | tomas@workhub.local | Worker123! |

You can also create your own account on the Register page (as poster or worker).

## Try it in 6 steps

1. Log in as **poster** and choose *Post a job*.
2. Log out, log in as **admin** and approve the job on the *Approvals* page.
3. Log in as **worker**, open the job and press *Opt in*.
4. Log in as **poster** again, open the job and choose the worker.
5. When the work is done, the poster presses *Mark completed*.
6. The worker's page now shows the money earned.

## Main features

- **Search:** by keyword, category, pay range and dates. Results update while you type (live search).
- **Totals:** number of jobs, total pay and average pay for the jobs you searched.
- **Cards or table:** choose how jobs are shown. The site remembers your choice.
- **Photos:** up to 3 per job (JPG, PNG or WEBP, max 2 MB each).
- **Admin report:** a printable summary of jobs, pay and users.
- **Footer** on every page with the team name, year and contact link.

## Cookies

| Cookie | Why | How long |
| --- | --- | --- |
| `sid` | Keeps you logged in | 2 hours of inactivity |
| `listview` | Remembers cards or table view (stores only the word `cards` or `table`) | 1 year |

Neither cookie contains personal data.

## Security (short list)

- Passwords are hashed (scrypt) and never stored as plain text.
- Every form has a secret token (CSRF protection).
- Database commands use safe placeholders (no SQL injection).
- Text typed by users is escaped before it is shown (no script injection).
- Each page checks the user's role, and posters can only change their own jobs.
- Uploaded files are checked by size and by their real file type, and saved with random names.

## Project folders

| Path | What is inside |
| --- | --- |
| `server.js` | Starts the server, handles sessions, cookies and security checks |
| `src/routes.js` | All pages and actions (who may do what, database queries) |
| `src/lib.js` | Helpers: passwords, sessions, form and upload reading |
| `src/render.js` | Small tool that fills the HTML templates with data |
| `src/db.js` | Opens the database and adds the demo accounts |
| `database/schema.sql` | The 5 database tables |
| `database/demo.js` | Adds the example jobs (`npm run demo`) |
| `templates/` | All HTML files. `layout.html` is the main one (header, menu, footer) |
| `public/css/styles.css` | All styling |
| `public/js/app.js` | The only browser JavaScript: print button and live search |
| `uploads/` | Job photos |
| `tests/smoke.js` | Automatic tests |
| `docs/` | Technical report (PDF and Word) |

## Database

Five tables: `users`, `categories`, `jobs`, `job_photos`, `applications`. The `applications` table links workers to the jobs they opted in to. Deleting a job also deletes its photos and applications. A category that still has jobs cannot be deleted.

## Edit the website

- To change a page, edit its file in `templates/pages/` and refresh the browser. No restart is needed.
- To change colours, edit the variables at the top of `public/css/styles.css`.
- To change the footer or menu, edit `templates/layout.html`.

## Run the tests

```
npm test
```

This starts a temporary copy of the site and runs 45 checks. At the end you should see `45 passed, 0 failed`.

## Technology

HTML, CSS, JavaScript (no framework) · Node.js · SQLite (built into Node) · VS Code + Node.js · GitHub

## Known limits

- Everyone is logged out when the server restarts.
- No online payment, password reset or e-mail check.
- Node shows a warning that its SQLite feature is "experimental". This is normal.

## Third-party code and AI

No third-party packages, images or fonts are used.
**AI declaration:** AI was used to organize and generate some parts of this README.md.
