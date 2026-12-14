# Work for Hire – one-time odd-jobs marketplace (PW2 2026)

**Team: Ultimate Duo** · 2026 · Practical Work II, WWW Development Technologies, Vilnius University.  
Students: [write both names here] · Contact: emran.hossen@knf.stud.vu.lt

People post small jobs (moving trash, cleaning, assembling, errands – nothing needing a licensed professional) with a
one-time price, details, photos, date and time. An **admin approves or rejects** each post. **Workers opt in** to approved
jobs and the poster picks one. Everyone can register, log in and log out.

**Team:** Student A (…responsibilities…), Student B (…responsibilities…) – *fill in before submitting.*

## Requirements
- **Node.js 22.13 or newer** (https://nodejs.org). Nothing else: **no `npm install`**, no external packages.
  (Uses Node's built-in `node:sqlite`, `http` and `crypto`.)

## Run locally
```
cd workhub
npm start          # or: node --no-warnings server.js
```
Open http://localhost:3000. The database (`database/workhub.db`) is created from `database/schema.sql` and filled with
demo accounts and categories on first start (no jobs: post your own, or run `npm run demo` once to add 8 realistic example jobs for the defence). To reset everything: stop the server and delete `database/workhub.db` and the files in `uploads/`.
Other port: `PORT=4000 npm start` (Windows PowerShell: `$env:PORT=4000; npm start`).

## Demo accounts
| Role | Email | Password |
|---|---|---|
| Admin | admin@workhub.local | Admin123! |
| Poster (needs work done) | poster@workhub.local | Poster123! |
| Worker | worker@workhub.local | Worker123! |

New users register themselves as *poster* or *worker*. The admin role can only be created in the database/seed.

## Main workflow
1. Poster registers → **Post a job** (title, category, details, pay, location, date/time, up to 3 photos).
2. Job is `pending` and invisible publicly. Admin opens **Approvals** → approve, or reject with a reason.
3. Approved job appears in **Find work** (search by keyword, category, pay range, date range).
4. Worker opens the job → **Opt in**. Poster sees applicants → **Choose this worker** (job becomes `assigned`, contact details revealed).
5. Poster marks the job **completed & paid** (payment itself happens offline/in person – not processed by the site).

## Features mapped to the PW2 brief
- **DB:** 5 tables – `users`, `categories`, `jobs`, `job_photos`, `applications` (PK/FK, CHECK, UNIQUE, ON DELETE CASCADE/RESTRICT/SET NULL).
- **CRUD:** categories (admin: add/rename/delete, delete blocked while in use), jobs (create/read/update/delete with confirmation page), applications (create/withdraw/accept), photos (add/remove).
- **Roles:** admin / poster / worker + ownership rule (only the owner edits or deletes a job).
- **Search:** keyword + category (joined table) + pay range + date range.
- **Calculation:** count / sum / average pay of the filtered jobs; worker earnings; poster spend; home page statistics.
- **Print report:** `/admin/report` (print button + print stylesheet).
- **Footer:** every page shows the team name (Ultimate Duo), the year (2026) and a contact e-mail link (`templates/layout.html`).
- **Cookies:** (1) session cookie `sid` - keeps you logged in; HttpOnly, SameSite=Lax, 2 h idle expiry; `Secure` is added automatically on HTTPS. (2) preference cookie `listview` - remembers whether the job list is shown as cards or a table; value is only `cards` or `table` (non-sensitive), SameSite=Lax, lifetime 1 year, set when you press Cards/Table on the Find work page.
- **Asynchronous feature:** live search on Find work (`public/js/app.js`): typing or changing a filter sends `fetch('/jobs?...&partial=1')` after 300 ms, the server returns only the results fragment (`templates/partials/job-results.html`) and the page updates without reload. It shows a loading message, an error message if the request fails, and an empty state. Without JavaScript the Search button works as a normal form.
- **Security:** scrypt password hashing, session id regenerated on login, CSRF token on every POST, parameterized SQL
  everywhere, output escaping (`esc()` in `src/render.js`, applied to every `{{value}}`), upload checked by size + magic bytes + random filename,
  whitelisted static paths, CSP and security headers, server-side validation, generic error pages, Post/Redirect/Get.
- **Accessibility:** semantic landmarks, labels on all fields, field-level error messages, skip link, visible focus.

## Structure
```
server.js              HTTP server, sessions, CSRF check, static files, router dispatch
src/lib.js             password hashing, sessions, body/multipart parsing, image detection
src/db.js              opens SQLite, runs schema, seeds demo data
src/routes.js          request handling + data access (prepares data for the templates)
src/render.js          tiny template engine (reads the .html files in /templates)
templates/layout.html  MAIN HTML FILE: <head>, header/menu, footer shared by every page
templates/pages/       one .html file per page (home, jobs, job, login, register, ...)
templates/partials/    reusable pieces (job card, approve/reject form)
public/css/styles.css  the one shared stylesheet (same style as the Practical Report One site)
public/js/app.js       print button only
database/schema.sql    tables
tests/smoke.js         automated checks incl. negative security tests (npm test)
```

## Editing the HTML
Templates are plain HTML plus a few tags. Templates are re-read on every request: edit a `.html` file, save, refresh the browser (no restart).
- `{{name}}` prints a value, HTML-escaped (safe). `{{{csrf}}}` prints raw HTML and is used only for the hidden CSRF input.
- `{{#if x}}...{{else}}...{{/if}}` shows a block conditionally.
- `{{#each list}}...{{/each}}` repeats a block for every item (`{{else}}` shows when the list is empty).
- `{{> job-card}}` inserts `templates/partials/job-card.html`.
Which values a page can use is set in `src/routes.js` (look for `c.view(status, 'page-name', title, { ...data })`).

## Tests
`npm test` runs a temporary copy of the app and checks CRUD, roles, ownership, CSRF, XSS escaping, upload validation,
path traversal, login/logout, footer, preference cookie and the live-search fragment (45 checks). You still need to add your own manual test matrix (browsers, keyboard, responsive, HTML/CSS validator) for the report.

## Known limitations
- Sessions are kept in memory (server restart logs everyone out).
- No payment processing, no login rate limiting, no email verification/password reset.
- `node:sqlite` is marked experimental by Node (prints a warning unless `--no-warnings` is used).

## Third-party / AI declaration
No third-party packages or media. **Declare here any AI assistance you used** (it is also required in the report) (this project skeleton was generated with Claude; you must review, test and be able to explain every file for the defence).


## Documentation
The `docs/` folder holds the technical report (PDF and DOCX).
