# PMI UAE Chapter: Speaker Approvals

Two small web apps for reviewing the speakers who register at https://pmiuae.org/speaker-registration:

| App | Who | What they can do |
|---|---|---|
| **Board app** (`board-app/`) | The 8 board members, each with their own username and password | See every registration. Approve, reject, put on hold or reset to pending. Add comments. Each action is logged with the member's name and the time. |
| **Volunteer app** (`volunteer-app/`) | Volunteers, each with their own username and password | See every speaker, who approved them, when, and the approval comment. Update the **coordination stage** of approved speakers. They **cannot** approve or reject anyone. |

**Coordination stages** (approved speakers only): *Not started → In communication → Session scheduled (with the date) → Completed*, plus *Not proceeding* if a speaker drops out. Volunteers and board members can both update the stage. Each change is logged with the person's name, so the board can see how each approved speaker is moving. Once a speaker is marked *Completed* or *Not proceeding*, they move to the **Past speakers** tab automatically, so **Approved** only lists speakers still to be scheduled. Moving them back to an earlier stage returns them to Approved.

Everything used is free and open: a Google Sheet, Google Apps Script, Netlify (free tier) and plain HTML, CSS and JavaScript with no npm packages. Nothing goes to sleep: Apps Script and Netlify Functions run on demand, so it doesn't matter if nobody opens the app for months.

## How the pieces connect

```
pmiuae.org (Joomla + RSForm! Pro)
        │  "Post to Location (Silent Post)" runs on every submission
        ▼
Google Apps Script web app  ──►  Google Sheet
        ▲                         • Submissions   (one row per speaker)
        │ secret keys             • Activity Log  (every decision, comment, stage change)
        │
 ┌──────┴────────────────┐
 │ Netlify Functions     │  (the keys stay on the server, never in the browser)
 ├───────────────────────┤
 │ Board app     (BOARD_KEY: read + write)
 │ Volunteer app (VOLUNTEER_KEY: read + coordination stage only)
 └───────────────────────┘
```

**Why not Make.com and the inbox?** RSForm! Pro can already send each submission straight to a URL (the *Post to Location* screen in your screenshot). Sending it to the Sheet directly is instant and needs no email parsing. It also has no Make.com operation limits and no extra account to look after. The notification emails to pmiuaemarketing@gmail.com carry on as before.

---

## Setup (about 30 minutes, one time)

### 1. Create the Google Sheet and the backend

Do this while signed in to the chapter's Google account (e.g. pmiuaemarketing@gmail.com) so the chapter owns the data.

1. Create a new Google Sheet called **PMI UAE – Speaker Registrations**.
2. Open **Extensions › Apps Script**. Delete the sample code, paste the whole of [`apps-script/Code.gs`](apps-script/Code.gs), and save.
3. In the function dropdown at the top choose **`setup`** and click **Run**. Approve the permission prompt; it is your own script.
   This creates the **Submissions** and **Activity Log** tabs and three secret keys.
   Open **View › Logs** (or *Execution log*) and copy the three keys: `FORM_KEY`, `BOARD_KEY` and `VOLUNTEER_KEY`.
   (They are also kept under ⚙️ *Project Settings › Script Properties*.)
4. Click **Deploy › New deployment** › type **Web app**:
   - *Execute as:* **Me**
   - *Who has access:* **Anyone** (the secret keys protect it)
   Click **Deploy** and copy the **Web app URL**, which ends in `/exec`.

> If you later change `Code.gs`, use **Deploy › Manage deployments › Edit › Version: New version**. That keeps the same URL.

### 2. Connect RSForm! Pro (Joomla)

In the Joomla admin: **Components › RSForm! Pro › Manage Forms › Speaker Registration › Form Properties › Extras › Post to Location (Silent Post)**.

| Setting | Value |
|---|---|
| Enabled | **Yes** |
| Silent | **Yes** (the visitor still sees your normal thank-you page) |
| Method | `POST` |
| Post to URL | your Apps Script **Web app URL** |

Under **Custom Fields**, click **Add** for each row below. In the *Value* column, replace the part before `:value` with the **Name** of the field in your form. You can find it under **Form Fields**; it is the internal field name, not the label. For example, if the name field is called `FullName`, the value is `{FullName:value}`.

| Name | Value (example) |
|---|---|
| `secret` | *your FORM_KEY* |
| `name` | `{FullName:value}` |
| `email` | `{Email:value}` |
| `linkedin` | `{LinkedIn:value}` |
| `phone` | `{Phone:value}` |
| `about` | `{AboutYou:value}` |
| `topic` | `{WhatYouWouldLikeToTalkAbout:value}` |
| `description` | `{Description:value}` |
| `relevance` | `{Relevance:value}` |
| `video` | `{Video:value}` |
| `mode` | `{Mode:value}` |

Click **Save**, then send one test registration on the website. A new row with an ID such as `SPK-0001` should appear in the **Submissions** tab within a few seconds.

> If a column stays empty, the field name in `{…:value}` is probably wrong. The **Raw Data** column shows exactly what RSForm sent, which helps you correct it. The script also tries to match fields by name on its own, but the explicit custom fields above are the reliable route.

### 3. Bring in past registrations (optional)

RSForm! Pro › **Submissions** › select the form › **Export** to CSV. Copy the rows into the **Submissions** tab under the matching column headings and leave **ID** and **Status** empty. The next time anyone opens the app, every pasted row gets an ID and the status **Pending**.

### 4. Deploy the two apps on Netlify

Put this folder in a GitHub repository (private is fine). Then create **two** Netlify sites from the same repository:

| Netlify setting | Board site | Volunteer site |
|---|---|---|
| Base directory | `board-app` | `volunteer-app` |
| Build command | *(leave empty)* | *(leave empty)* |
| Publish directory | `board-app/public` (auto from `netlify.toml`) | `volunteer-app/public` |

**Environment variables:** *Site configuration › Environment variables*.

Board site:

| Variable | Value |
|---|---|
| `APPS_SCRIPT_URL` | Web app URL from step 1 |
| `BOARD_KEY` | `BOARD_KEY` from step 1 |
| `SESSION_SECRET` | a long random string (e.g. run `openssl rand -hex 32`) |
| `BOARD_USERS` | `Joelle:pw1,Jamna:pw2,Hakim:pw3,Nida:pw4,Abubaker:pw5,Saleem:pw6,Nikki:pw7,Amina:pw8` |

Volunteer site:

| Variable | Value |
|---|---|
| `APPS_SCRIPT_URL` | Web app URL from step 1 |
| `VOLUNTEER_KEY` | `VOLUNTEER_KEY` from step 1 |
| `SESSION_SECRET` | a **different** long random string |
| `VOLUNTEER_USERS` | `Sara:pw1,Omar:pw2,…` (one entry per volunteer, same format as `BOARD_USERS`) |

Notes:
- Usernames are not case-sensitive (`nikki` works for `Nikki`). Passwords can contain any character except a comma.
- To change a password, or add or remove a board member, edit `BOARD_USERS` and click **Deploys › Trigger deploy**. A removed member is signed out straight away.
- Volunteers work the same way through `VOLUNTEER_USERS`. Changing someone's password signs them out.
- Both sites can use a custom domain, e.g. `board.pmiuae.org` and `speakers.pmiuae.org`.

---

## Using it

**Board app**
- The tabs at the top show how many speakers are Pending, Approved, On Hold and Rejected. Pending is shown by default.
- Click a speaker to see the full proposal, contact details, intro video and the **board activity** timeline.
- Optionally write a comment, then click **Approve**, **On hold** or **Reject**. **Comment only** adds a note without changing the status. **Reset to pending** undoes a decision.
- Every status change asks for confirmation first, so a stray tap on a phone changes nothing. While a change is saving, the screen is locked with a *Saving…* overlay until it's stored and the list has refreshed.
- **Already spoke** (on Pending and On Hold speakers) is for people who have already given their session with us. They are recorded as approved and go straight to **Past speakers**, with no scorecard needed. **Approve** is only for speakers who are still to be scheduled.
- **Archive as spam / test** (bottom right) is only for entries that aren't real applications: test entries, spam and duplicates. It makes no decision about the speaker. An archived entry moves to the **Archived** tab on the far right, drops out of **All**, and is hidden from volunteers completely. It is logged like any other action, and **Restore** brings it back to Pending. (In the Sheet the status is still stored as `Closed`.)
- **Scorecard:** each board member scores a speaker 1–5 on *Topic relevance*, *Expertise & experience*, *Audience value* and *Communication & engagement* (total out of 20: 17–20 Highly recommended, 14–16 Recommended, 10–13 Consider, below 10 Not recommended), and marks *Face-to-face*, *Webinar*, *Panel discussion* and *Industry workshop* as Yes / Maybe / No. All four scores are needed to **Approve**. **Save scorecard** saves it without changing the status.
- **Up to 3 board members** review each speaker; after that the scorecard is closed to others. Re-submitting your own scorecard replaces it. Each speaker shows the reviews, the **average score**, the recommendation and the formats they suit.
- **Approvals needed:** by default **one** approval moves a speaker to Approved. To require 2 or 3, set `REQUIRED_APPROVALS` in Code.gs, or add a Script Property `REQUIRED_APPROVALS` (no redeploy). Until enough members approve, the speaker stays Pending with "1 of 2 approvals". **Reset to pending** clears the approvals.
- The list can be sorted by **Highest score** and filtered by format (e.g. *Webinar*). Scorecards are stored in the **Reviews** tab of the Sheet, and each speaker's summary in the *Reviews*, *Approvals*, *Average Score*, *Recommendation* and *Suitable For* columns of **Submissions**.
- Volunteers see only the recommendation and the formats a speaker suits, never individual scores or comments.
- If two members act on the same speaker at the same moment, the second one is told it has just changed and sees the latest version, so nothing is silently overwritten.
- Every action goes into the **Activity Log** tab of the Sheet: time, member, action, comment, and the status before and after.

**Direct links (both apps)**
- Every speaker has their own link, e.g. `https://pmiuae-speaker-registration.netlify.app/#SPK-0068`. The address bar updates as you open speakers, and **Copy link** on a speaker copies it.
- Opening a link goes straight to that speaker, in whichever tab they're in. If you're signed out, you sign in first and then land on the speaker. The phone's back button returns to the previous speaker.
- Links only open for people who can sign in. Volunteers can't open board-only (archived) entries.

**Volunteer app**
- Opens on **Approved** speakers. Each card shows who approved it and the current coordination stage. Chips above the list filter by stage, e.g. everyone still *Not started*.
- The detail page shows the approver, the date, the approval comment and the speaker's contact details. It also shows a **Speaker coordination** tracker.
- **Update progress:** choose the stage and add the session date when it's scheduled, plus an optional note, then click **Save update**. **Add note only** records a note without changing the stage.
- Volunteers see board decisions and every coordination update in the Activity timeline. They don't see the board's internal "comment only" notes.

**For the board:** the same tracker, stage chips and timeline appear in the board app, and board members can update the stage too. Stage changes from volunteers are marked with a *Volunteer* tag. In the Sheet they appear in the **Coordination Stage**, **Session Date** and **Coordinator** columns and in the **Activity Log**.

## Security, in short
- Passwords and keys live only in Netlify environment variables and Apps Script properties. None of them are in the browser or in this repository.
- Sign-in uses a signed, HttpOnly, SameSite=Strict cookie: 12 hours for board members, 14 days for volunteers.
- The volunteer site holds only the volunteer key. The backend lets that key change the coordination stage of approved speakers and nothing else; board decisions are refused.
- Every change is recorded under the signed-in person's name. The browser cannot choose that name.
- Values typed into the form can't turn into spreadsheet formulas.

## Trying it locally

You need Node 18 or later. No Google account is needed: this runs the real `Code.gs` against an in-memory sheet with three sample speakers.

```bash
node dev/server.mjs
```

- Board: http://localhost:8888 (any board member's name, password `test`)
- Volunteer: http://localhost:8889 (username `Sara` or `Omar`, password `volunteer`)

## Files

```
apps-script/Code.gs              Google Sheet backend (paste into Apps Script)
board-app/                       Netlify site for the board
  netlify/functions/api.mjs      sign-in + read/write API
  public/                        index.html, app.js, styles.css, logos
volunteer-app/                   Netlify site for volunteers
  netlify/functions/api.mjs      sign-in + read API + coordination updates
  public/                        same UI files, data-mode="volunteer"
dev/                             local preview with a fake Apps Script
```

`app.js` and `styles.css` are the same in both apps. After editing them in `board-app/public/`, copy them across:

```bash
cp board-app/public/{app.js,styles.css} volunteer-app/public/
```
