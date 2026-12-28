# Affinity calendars: event tagger + Moms with Toddlers, Brooklyn (V1 spec)

**Status:** draft for Shawn, 2026-12-28. No code written. Supply check done the same day (§7).

**What it is:** one pool of real New York events, a tagger that decides who each event is for, and calendars that are a filter on that pool. The first is **Moms with Toddlers, Brooklyn**: five to seven checked picks a week, approved by Shawn, on a public page people can follow.

**What it is not:** an open listings feed, an automatic publisher, or a set of fake meetups. A pick is someone else's event that Leaf recommends. It never shows a host, a guest list or an RSVP button.

**Goal of V1:** find out whether a useful weekly list earns follows and brings people back. If it does, calendar number two is a new audience definition plus its sources, not a new build.

---

## 1. Decisions in this spec

| Decision | Why |
|---|---|
| **New `PoolEvent` class, not `ScrapedEvent`** | Three behaviors of `ScrapedEvent` break this use (§2). Changing them risks the marketplace and Club Neighbor. |
| **Picks are their own class, not plans or plan ideas** | `EventGroup` implies a host and RSVPs. Generated `CalendarGeneratedPlan` rows are now shown to owners only, and other jobs retire, date and pitch them to hosts. |
| **The model reads facts and judges fit; code decides** | "Ages 5+" must be a rule that can be tested, not a model's mood. |
| **An audience calendar is marked by `Groups.audienceKey`, with `orgType` left as `community`** | `orgType === 'neighborhood'` switches on turf rules, pills and host recruiting. None of those fit a borough-wide calendar. |
| **Shawn approves every pick** | Same gate as deals and outings. Nothing publishes on silence. |

---

## 2. What exists, and what gets in the way

**Reused as is**

| Piece | Where (`leaflets-server/cloud/`) |
|---|---|
| Event-page check: dates, time, price, sold out, cancelled | `readEventPageFacts`, `firecrawl-functions.js` |
| Putting venues on the map | `locateScrapedEvents`, `firecrawl-functions.js`. It only needs `venue` on the row and writes `placeId`, `geoPoint`, `formattedAddress`. |
| Claude JSON calls | `generateJsonWithClaude`, `claude-client.js` |
| Local wall-clock dates | `parseWallClockInTimezone`, `timezone-utils.js` |
| Follow and its source tag | `followCalendarViaWeb`, `?src=` → `GroupMembership.followSource` |
| Add to calendar | `/api/ics` (web) |

**Gets in the way**

| Problem | Effect here |
|---|---|
| `scrapeEventPageInternal` treats the same name + category + city as a duplicate | "Toddler Storytime" at five library branches is saved once. So is next week's session, until the first row is cleared. |
| Rows marked `recurring` are never cleared, and their date isn't refreshed | A weekly class keeps its first date and then blocks its own future sessions. |
| `ScrapedEvent` feeds other features by city or distance, with no audience filter | Toddler classes would appear in the marketplace and could be suggested as Club Neighbor outings. |
| The weekly digest skips anyone with no plans (`composeDigest` returns `no-plans`) | Someone who follows only this calendar would never hear from Leaf. |
| `/org/[shareId]` loads its content in the browser; no sitemap exists | Search engines get a title and little else. |
| `adminCreateCalendarFromPrompt` adds AI starter events and turns audience rotation on by default | The page would open with invented starters, and its dashboard ideas would rotate to dads, seniors and so on. |

---

## 3. Weekly flow

```
Tue  read sources      → PoolEvent rows
     locate + tag      → facts and per-audience fit
Wed  pick              → up to 10 CalendarPick rows, status 'suggested'
     admin reviews     → approve / edit / drop                 ← the only gate
Thu  approved picks go live for Fri–Thu
Daily  re-check picks happening tomorrow → withdraw if cancelled or moved
Thu–Sun  weekly digest mentions the picks
```

Jobs follow the existing pattern: a `/jobs/<name>` route in `index.js`, plus a line in `.ebextensions/cron-jobs.config`.

| Job | When (UTC) | Does |
|---|---|---|
| `readPoolSources` | Tue 09:00 | Reads due sources, then locates and tags new or changed events |
| `pickAudienceEvents` | Wed 12:00 | Suggests picks for each audience calendar |
| `publishCalendarPicks` | Thu 13:00 | Makes approved picks live; retires last week's |
| `recheckCalendarPicks` | Daily 11:00 | Re-reads the page of every live pick happening tomorrow (library picks: its feed or approved access, §7c) |

Times are fixed in UTC, so Thursday's publish is 8 AM in New York in winter and 9 AM in summer.

Every job takes `dryRun` and writes nothing when it is true. Approving after Thursday's run makes that pick live at once. If nothing is approved by Thursday 13:00, the page keeps any earlier picks that are still ahead, and ops gets one alert.

---

## 4. Data model

### 4a. `PoolSource`: a page Leaf reads

| Field | Type | Notes |
|---|---|---|
| `name`, `url` | String | |
| `kind` | String | `listing` (events on the page) \| `index` (find the newest article, then read that) |
| `trust` | String | `organizer` \| `roundup`. A roundup only leads us to an event (§5c). |
| `audienceHints` | [String] | Which audiences it was added for. Reporting only; never decides fit. |
| `everyDays` | Number | Default 7 |
| `active`, `lastReadAt`, `lastCount`, `failures` | | Three failed or empty reads in a row flags it in admin |

### 4b. `PoolEvent`: one dated occurrence

| Field | Type | Notes |
|---|---|---|
| `key` | String | Unique: normalized title + venue + local start. **Venue and date are both in it**, so branches and weeks stay separate. |
| `name`, `venue`, `eventDescription`, `price`, `imageURL` | String | Same names as `ScrapedEvent`, so the locate helper works unchanged |
| `eventURL` | String | The organizer's own page when known |
| `startsAt`, `endsAt`, `timeKnown` | Date, Date, Boolean | A real date in `America/New_York`, not text |
| `seriesKey` | String | Title + venue, without the date. Used to avoid repeats. |
| `source` | Pointer | `PoolSource` |
| `placeId`, `geoPoint`, `latitude`, `longitude`, `formattedAddress`, `enriched` | | From the locate helper |
| `contentHash` | String | Of name, venue, description, price. A change triggers a re-tag. |
| `facts` | Object | §5a |
| `audiences` | Object | `{ moms_toddlers: { fit, reason, blockedBy, version } }` |
| `status` | String | `open` \| `cancelled` \| `past` |

Past rows are kept for 90 days, then deleted.

### 4c. `CalendarPick`: an event on a calendar

| Field | Type | Notes |
|---|---|---|
| `calendar`, `poolEvent` | Pointers | One row per pair |
| `status` | String | `suggested` \| `approved` \| `live` \| `dropped` \| `withdrawn` \| `past` |
| `weekOf` | String | The Friday it starts, `2027-01-08` |
| `title`, `blurb`, `goodToKnow` | String | Leaf's own words; editable in admin |
| `ageLabel`, `priceLabel` | String | "18 months–3 years", "Free" |
| `snapshot` | Object | Date, venue, address and link as approved |
| `dropReason` | String | `wrong_age`, `too_far`, `not_interesting`, `bad_info`, `other` |
| `interestCount`, `detailsClicks` | Number | |
| `approvedBy`, `approvedAt`, `checkedAt` | | |

### 4d. `CalendarPickInterest`

`pick`, `user`, unique per pair, counted per person across linked accounts (`resolveIdentity`).

### 4e. `Groups`

One new field: `audienceKey` (`'moms_toddlers'`). Its presence turns on everything in this spec. Declare all of the above in `schema-init.js`. Every new class is master-key only; clients read through cloud functions.

---

## 5. The tagger

New files: `audience-tag-rules.js` (pure, unit-tested) and `audience-tagger.js` (Parse and Claude).

### 5a. Step one: read the facts

Claude gets events in batches of 20 and returns facts for each. **Anything not stated is `null`, never guessed.**

| Fact | Values |
|---|---|
| `ageMinMonths`, `ageMaxMonths` | Numbers or null. "Ages 2–4" is 24 and 59. |
| `ageEvidence` | The exact words the age came from |
| `format` | `storytime`, `music`, `play`, `art`, `nature`, `show`, `class`, `market`, `social`, `other` |
| `setting` | `indoor`, `outdoor`, `both` |
| `caregiver` | `stays`, `drop_off` |
| `alcoholLed`, `adultsOnly` | Boolean |
| `cost` | `free`, `paid`, `donation`, plus the lowest price in cents |
| `signup` | `none`, `required`, `first_come` |
| `strollerNote` | Only if the page says something |

Code checks that `ageEvidence` really appears in the source text. If it doesn't, both ages become null.

### 5b. Step two: judge the fit

In the same call, Claude scores each active audience it was given:

| Fit | Meaning |
|---|---|
| 3 | Made for this audience |
| 2 | Clearly works for them |
| 1 | They could go, but nothing about it is for them |
| 0 | Wrong for them |

Each score has a one-sentence reason. Then the audience's **hard rules run in code and can only lower it**. A block sets fit to 0 and records `blockedBy`.

### 5c. Handling the text

- Event text is untrusted. It goes in a delimited block, the prompt says to treat it as data, and only known fields with valid values are kept.
- An event the reply misses is retried once alone, then left untagged. **Untagged never means eligible.**
- If Claude isn't configured or fails, the job stops and alerts. There is no keyword fallback.
- For a `roundup` source, Leaf follows the link to the organizer's page and uses that. No organizer page means no pick. Leaf doesn't copy a roundup's wording, photos or ranking.

### 5d. When it runs again

Only when `contentHash` changes, or the audience's `version` goes up. Adding an audience tags upcoming events for that audience only.

### 5e. An audience is a definition

```js
// audiences.js
moms_toddlers: {
  version: 2, // 2: kids' and family events with no stated age; shows for ages 3 and up
  brief: 'Mothers and other caregivers with a child of about 1 to 3, in Brooklyn. ...',
  area: { borough: 'Brooklyn' },
  ages: { fromMonths: 12, toMonths: 36 },
  hours: { earliest: '08:30', latestStart: '17:30' },
  maxPriceCents: 3500,
  week: { suggest: 10, min: 3, target: 7 },
}
```

This lives in code so each change is reviewed and tested. An admin editor can wait until there are three or more audiences.

---

## 6. Rules for Moms with Toddlers

**Blocked (fit becomes 0)**

| Rule | Detail |
|---|---|
| Wrong age | A stated range that doesn't overlap 12–36 months, or only touches it at 36 ("ages 3–5"). **Exception:** a show for "ages 3 and up" passes, but ranks below one that welcomes younger children. |
| Baby-only | The text says babies only, not yet walking, or lapsit, whatever the stated range |
| Age unknown | No stated age, unless Claude scored it 2 or 3 **and** the event's own words or its listing's tags say it's for toddlers, young children, kids, families or all ages. Skill lessons (chess, coding, an instrument) with no stated age stay blocked. |
| Adults only | `adultsOnly` or `alcoholLed` |
| Drop-off | `caregiver: drop_off`. This calendar is for going together. |
| Hours | Starts before 8:30 AM or after 5:30 PM, or the time is unknown |
| Place | Address isn't in Brooklyn, however good the event, or the venue couldn't be located |
| Price | Over $35 for one adult with one toddler |
| Not a single visit | Semester or multi-week classes that can't be joined for one session |

**Changed 2026-12-28 after Shawn labeled 34 events (§10):** the age-unknown rule was loosened and the "ages 3 and up" show exception added. Baby-only, Queens and semester events stay blocked.

Brooklyn is read from the located address (`Brooklyn, NY`), not from distance, which would let in Lower Manhattan.

**Choosing the week.** Fit must be 2 or 3. Rank by fit, then by these adjustments:

- Up: free, no signup, a one-off event, a venue not picked in the last three weeks.
- Down: starts between 12:30 and 2:30 PM (nap time), signup required within a day, same `seriesKey` picked in the last four weeks.

Then fill the list so that it has:

- no more than **2** picks from one venue, and **2** storytimes
- at least **2** free picks and **2** on the weekend, when available
- at least **1** indoor pick from November through March
- at least **3** different parts of Brooklyn, when available

Never pad. If fewer than three picks pass, suggest what there is and tell the admin why the rest failed.

**Before suggesting,** read each candidate's own page with `readEventPageFacts`. Drop it if cancelled, sold out, or if the date doesn't match. Check library events against its feed or approved access instead (§7c).

---

## 7. Sources, and the supply check

**Checked by hand on 2026-12-28, for events through 2027-01-11. Supply passes: 173 events against a bar of 15. But 172 of them are Brooklyn Public Library, and 130 of those are storytimes.** Four organizers outside the library now add at least 2 picks a week through January 30 (§7d).

**The library count can't be automated yet.** Its event search opens in a browser but refuses scripted requests, so we need a feed or approved access from the library first (§7c).

### 7a. What each source allows

| Source | Use it? | What was found |
|---|---|---|
| [Brooklyn Public Library](https://discover.bklynlibrary.org/?event=true&eventage=Birth+to+Five+Years) | **Not yet: needs a feed or approved access** | The event search works in a browser, but on 2026-12-28 it answered all 18 scripted requests with "access denied". `robots.txt` allows reading, and no terms against reuse were found, but the refusal comes first. |
| [Gensa](https://www.gensa.family/new-york-city/events) (formerly Brooklyn Bridge Parents) | **Yes, as leads** | Current; weekly free list published 12/28. `robots.txt` allows it, and the public terms page has no ban on automated reading. |
| [Brooklyn Children's Museum](https://www.brooklynkids.org/calendar/) | **Yes** | `robots.txt` allows it, 10-second delay. No terms page found. The calendar loads by script; event pages are in its sitemap. |
| [Brooklyn Bridge Park](https://brooklynbridgepark.org/events/) | **Yes** | `robots.txt` allows it, 10-second delay. Its listing was stale (it stopped at Dec 27). Nature Storytime is monthly; next is Jan 21. |
| [Brooklyn Botanic Garden](https://www.bbg.org/about/conditions) | Ask first | Terms bar commercial use of its information without written permission |
| [Macaroni KID](https://brooklynnw.macaronikid.com/terms-conditions) | **No** | Terms ban harvesting by any process |
| [NYC for Free](https://www.nycforfree.co/terms-and-conditions) | **No** | Terms ban scraping for commercial purposes without consent |
| [Green-Wood](https://www.green-wood.com/terms-of-use/) | **No** | Terms ban robots. It listed nothing for toddlers in the window. |
| Prospect Park | Ask first | The site returned a bot check, which wasn't bypassed |
| [Prospect Gymnastics](https://www.prospectgymnastics.com/), [Private Picassos](https://www.privatepicassos.com/kids-studio-1), [Jalopy Theatre](https://jalopytheatre.netlify.app/performances), [Puppetworks](https://puppetworks.org/) | **Yes** | See §7d |
| [NYC Parks events feed](https://catalog.data.gov/dataset/nyc-parks-public-events-upcoming-14-days) | **Yes** | Official public feed of the next 14 days. 59 Brooklyn events through Jan 11, none passing: the ranger kids' events give no age. Worth reading again in spring. |
| [Industry City](https://industrycity.com/terms-of-use/), [City Point](https://www.citypointbrooklyn.com/terms-and-conditions), [Prospect Park Zoo and NY Aquarium](https://www.wcs.org/legal/terms-of-use) | **No** | Terms bar commercial use; the first two also ban robots |
| [Twinkle](https://twinkleplayspace.com/terms-and-conditions), [Recess Grove](https://www.recessgrove.com/terms) | **No** | Terms ban automated reading |
| Hopalong Andrew | **No** | `robots.txt` blocks Claude by name |
| Brooklyn Museum, Greenlight, Old Stone House, BAX, Brooklyn Conservatory | Ask first | Refused or challenged an automated request |
| Ume Ume | Ask first | Its schedule sits in Sawyer, which returned a bot check |

This is a reading of public pages, not legal advice.

### 7b. The count

| Library events tagged "Birth to Five" | |
|---|---|
| In the window | 212 |
| Cancelled, virtual, or outside the hours | -10 |
| Baby-only | -10 |
| Unclear: age, place or date | -8 |
| Ages 3 and up only | -4 |
| Already started when counted | -3 |
| Full, take-home kit, or duplicate | -5 |
| **Pass** | **172**, across 50 branches |

- 147 state a fitting age in their own words. 25 pass only on the library's "Birth to Five" label.
- **42 aren't storytimes:** open play 19, building and toys 10, art 4, science 3, music 3, yoga 2, author visit 1. That is 28 separate series.
- January 2 and 9 have 31 passing events, but only 5 aren't storytimes.
- 17 need registration, which usually opens 24 to 48 hours ahead.
- The museum adds one: Noon Year's Eve, December 31. Six or so others need a missing age, price or organizer page before they could count.

These are one reader's calls against §6 as it stood before the 2026-12-28 rule change, not Shawn's labels. The new rules would pass somewhat more events; the counts weren't redone.

### 7c. What this changes

1. **Get a feed or approved access from the library before building its reader.** Its event search refuses scripts, and we won't disguise requests or use another tool to get around that. Ask for start and end times, branch, age group, registration, cancellations and a link for each event. Until the library agrees, no job reads its events.
   - **If it says no or doesn't answer,** the calendar rests on the organizers in §7d: 4 to 6 picks a week in January, up to 4 of them from one gym, and almost none free. Find more organizers before launching that way.
2. **With library access, a full week works, but would be all library.** For January 1-7 there are enough non-storytime picks to fill seven places under the §6 limits. The same series return each week, so the list will feel repetitive within about a month.
3. **Launch with the four organizers in §7d.** They meet the goal of 2 picks a week from outside the library, but lean on one gym. Keep looking for free and weekend events.
4. **Baby-only sessions need their own rule.** "Birth to 18 months" overlaps 12-36 months on paper but often turns walkers away. Block it when the text says babies only, not walking, or lapsit.
5. **"Birth to Five" on the library's label counts as a stated age**, but ranks below an age in the text.

### 7d. Organizers outside the library

Checked 2026-12-28. No terms against reuse were found on these four sites, and `robots.txt` allows reading. None gives explicit permission either.

| Organizer | January events that pass | Price for two | Watch for |
|---|---|---|---|
| **[Prospect Gymnastics](https://www.prospectgymnastics.com/baby-toddler-gymnastics-brooklyn)**, Ditmas Park and Bed-Stuy | Toddler Playtime, 6 months to 4 years. [Ditmas Park](https://www.prospectgymnastics.com/service-page/toddler-playtime-ditmas-park): Wed, Thu, Fri mornings. [Bed-Stuy](https://www.prospectgymnastics.com/service-page/toddler-playtime-bed-stuy): Sun, Tue, Thu, Fri mornings. [Parent/Tot Music](https://www.prospectgymnastics.com/service-page/parent-tot-music-class-bed-stuy), Bed-Stuy: Fri 10:30 | $20, $25, $30 | Signup required and sessions fill |
| **[Private Picassos](https://www.privatepicassos.com/kids-studio-1)**, Clinton Hill | Toddler Dance, ages 2–3: Mon 9:30, Jan 11 and 25 (not 18). [Author reading with Stephen Savage](https://www.privatepicassos.com/upcoming-classes-events), all ages: Sun Jan 24, 4 PM | $35; free | Dance is exactly at the limit, and adults wait in the front room rather than join in |
| **[Jalopy Theatre](https://jalopytheatre.netlify.app/kids-classes)**, Columbia Street Waterfront | Tuesday Morning Music, all ages: Jan 12, 9:30 and 10:30. [Ms. Marilyn & Friends](https://jalopytheatre.netlify.app/performances), family show with songs in Spanish: Sun Jan 17, 12:30 | $25 a family; $20 in advance | Only Jan 12 is listed for Tuesdays. Ms. Marilyn gives a family price but no age, so it needs Shawn's eye. |
| **[Puppetworks](https://puppetworks.org/)**, Sunset Park | Nutcracker Sweets, ages 2+: Dec 29 and 30, 12:30 and 2:30. Three Little Lambs, ages 2+: Jan 2, 3, 9 and 10 | $23 | January showtimes aren't posted, so those dates are held. From Jan 16 through Aug 8 its shows are for ages 3+, which §6 now allows but ranks lower. |

**Picks a week from outside the library**, after the limit of 2 per venue, with each gym location counted as a venue:

| Week | Picks | Made up of |
|---|---|---|
| Jan 3–9 | 4 | All Prospect Gymnastics. Puppetworks adds 1 if its times are confirmed. |
| Jan 10–16 | 6 | Gym 4, dance, Tuesday music |
| Jan 17–23 | 5 | Gym 4, Ms. Marilyn |
| Jan 24–30 | 6 | Gym 4, author reading, dance |

- **It leans on one gym.** Without it, the four weeks have 0, 2, 1 and 2. Playtime also repeats weekly, so §6 ranks it down after its first pick.
- **Only one of these January events is free.** The free picks depend on library access (§7c).
- **Near misses.** Elizabeth Mitchell at Jalopy, Jan 9, costs $40. The Good Ms. Padgett at Jalopy, Jan 24, posts no time or price. Private Picassos' free Tuesday storytime appears only in [Gensa's guide](https://www.gensa.family/new-york-city/news/best-drop-in-indoor-activities-for-kids-in-brooklyn), not on its own site. The Transit Museum's toddler program is paused until May 31.
- **Building note.** Jalopy and the gym's calendar load by script, so a plain page fetch returns nothing. The gym's own pages also disagree on whether Ditmas Park's free holiday playtime is Dec 30 or 31.

---

## 8. The calendar

| Field | Value |
|---|---|
| Name | Moms with Toddlers, Brooklyn |
| Address | `/org/moms-with-toddlers-brooklyn` |
| Description | "The best things to do in Brooklyn with a 1 to 3 year old, checked every week. Dads, grandparents and sitters welcome." |
| Owner | The Leaf account |
| `audienceKey` / `orgType` | `moms_toddlers` / `community` |
| City | Brooklyn, NY, with center coordinates and **no** neighborhoods or radius, which leaves the turf rules off |
| Starter events | None |
| `audienceTagsEnabled` | `false`, explicitly |

Create it with a small admin function, `adminCreateAudienceCalendar({ audienceKey, name, shareId })`, because the existing prompt flow requires an AI template and adds its starters.

Leaf has no "unlisted" setting, so until it has one approved week, don't link to it anywhere and leave it out of the sitemap. Never collect a child's name, birthday or photo.

### 8a. The page

A **This week's picks** section sits above plans, grouped by day.

```
SAT, JAN 9
┌──────────────────────────────────────────────┐
│ [photo]  Toddler Time at McKinley Park        │
│          10:00 AM · McKinley Park Library     │
│          18 months–3 years · Free · Indoor    │
│          Songs and scarves, then free play.   │
│          Good to know: tickets at the desk    │
│          from 9:30.                           │
│          ♡ Interested   Details ↗   + Calendar│
└──────────────────────────────────────────────┘
```

(Sample content, not a real listing.)

- Under the heading: "Events run by other organizers. We check each one before it's listed." and the date last checked.
- **Details** opens the organizer's page and logs the click.
- **Interested** saves at once for a follower. For anyone else it opens the follow sheet and saves after they follow. This is the main route to a follow.
- Show the interested count only at 3 or more.
- A withdrawn pick stays until its day passes, marked "Cancelled by the organizer". Only people who tapped Interested are told.
- Photo: the venue's, from Google Places. Not the source's image.
- With no live picks: "New picks every Thursday", plus Follow. The current "No upcoming plans yet" message must not show.

Picks are fetched on the server in `page.tsx` and passed to `OrgCalendarClient`, so the text is in the HTML. That client file is about 10,000 lines, so the section goes in its own file, `src/components/CalendarPicks.tsx`. Read the bundled Next.js docs before writing it (`AGENTS.md`).

### 8b. Search

- Title: "Things to do with a toddler in Brooklyn this week · Leaf".
- Add `src/app/sitemap.ts` with audience calendars only. Plan links stay out.
- **No `Event` markup on this page.** My understanding is that Google wants it on a page about one event, not on a list. That corrects my earlier suggestion; confirm against Google's current guidance before adding it anywhere.

### 8c. The weekly digest

- In `composeDigest`, when a person has no plans but follows a calendar with live picks ahead, send a picks digest instead of skipping.
- Copy: "This week with your toddler: Toddler Time Sat 10 AM, + 5 more picks." It links to the calendar and must record the tap on its `DigestSend` row, as `/me` links do today.
- When they also have plans, plans lead as now. Picks add at most one line.
- Still one message per person per week. No push or text for each pick.
- The follow sheet says texts are "about this calendar's plans". For audience calendars, change it to "plans and weekly picks" **before the first send**.

---

## 9. Admin

A new page in `leaf-admin-portal`: **Audience picks**.

1. **To review:** suggested picks for the coming week, each with age evidence, fit reason, price, distance across Brooklyn and the source link. Approve, edit, or drop with a reason.
2. **Near misses:** events that scored 2 or 3 but were blocked, with the rule that blocked them. One click overrides any block except age and adults only.
3. **Sources:** last read, events found, events picked, failures, on/off.

Drop reasons are the tuning data. The same reason three weeks running means a rule needs changing.

---

## 10. Checking that the tagger is right

Before launch, collect **100 real events** and have Shawn mark each yes or no for this audience. Include at least 30 hard ones: school-age events, baby-only classes, drop-off camps, "family" concerts at 7 PM, and venues just over the borough line. Save it as a fixture in `leaflets-server/spec/`.

| Measure | Needed to launch |
|---|---|
| Of events the tagger accepts, the share Shawn accepts | 90% or more |
| Of events Shawn accepts, the share the tagger finds | 70% or more |
| Adults-only, or stated ages that exclude 12–36 months, accepted | **0** |

**First 34 labels, 2026-12-28.** Shawn said yes to 24 and no to 10. The rules were compared by hand, because the tagger isn't built.

- **Key corrected with Shawn's OK:** 5 yeses become no, because the rules above exclude them on purpose: three baby-only classes (`e003`, `e007`, `e014`), one in Queens (`e028`) and one semester class (`e021`). That leaves 19 yes and 15 no.
- **Result:** see the table. The rules were changed after seeing these 34 events, so this is a fit to them, not proof. The other 66 are the real test and are needed before launch.

| | Old rules | New rules |
|---|---|---|
| Yeses clearly accepted, of 19 | 8 | 15 |
| Yeses that need a judgment call | 5 | 3 (`e012`, `e030`, `e033`) |
| Yeses rejected | 6 | 1 (`e013`, an open house that never mentions children) |
| Noes accepted, of 15 | 0 | 1 (`e022`, a Spanish storytime with no stated age) |

Wrong picks cost trust and missed ones cost little, so precision comes first. Test the rules in unit specs with no network. Run the Claude half by hand when the prompt, the model or an audience's `version` changes. Try a smaller model against the same set; use it if it passes.

---

## 11. What it costs to run

`scrape-budget.js` puts a Firecrawl read at 5 credits. A typical week, estimated:

| Reads | Credits |
|---|---|
| 8 sources, plus 2 article pages behind an index (assumes a library feed, which needs none) | 50 |
| 15 candidate pages | 75 |
| 7 day-before checks | 35 |
| **Total** | **about 160 a week** |

Cap it at 300 a week per audience; past that, the job stops and alerts. Claude use is a few batched calls a week. Log tokens per run and read the real figure after week one.

---

## 12. Build order

| Phase | Contents | Done when |
|---|---|---|
| **0. Supply check** | §7 by hand (**done, passes**); 3–5 more organizers (**done, four**); the 100 labeled events; a feed or approved access from the library | 2 or more good picks a week from outside the library, and the library has agreed or Shawn has chosen to launch without it |
| **1. Pool and tagger** | §4a, §4b, §5, §6 rules, specs | Passes §10 |
| **2. Picks and admin** | §4c, picker, review page, daily check | Two dry-run weeks Shawn would have published |
| **3. Calendar page** | §8a, §8b | First approved week is live |
| **4. Digest** | §8c | A follower with no plans gets one correct message |

Phases 1 and 2 change nothing members can see. Server work follows the usual rules: straight to `dev-team-master`, boot-check, deploy only when asked. The web page must handle a server that doesn't send picks yet.

---

## 13. Measuring it

Judge after **four published weeks**. The bars are starting guesses, not benchmarks; reset them once there is real data.

| Measure | Keep going | Stop or rethink |
|---|---|---|
| Weekly supply | 5+ approved picks | Under 3, two weeks running |
| Visitors who follow | 10%+ | Under 3% |
| Followers who tap a pick each week | 20%+ | Under 8% |
| Wrong listings reported (time, age, cancelled) | 0–1 in total | 3 or more |

Report follows by `followSource`. Reserve tags now: `aud-ig`, `aud-org`, `aud-ad`, `aud-seo`. Digest links use `aud-digest`, so returning followers aren't counted as new.

---

## 14. Not in V1

- Instagram posts, ads and organizer emails. They need a few good published weeks to show. Ads for **hosted plans** on any admin-made calendar are specced separately in `PLAN_ADS_SPEC.md`; picks have no host, so they don't qualify.
- Turning a pick into a Leaf plan. The interest count is collected now so that decision has data. When it comes, **it needs a named host who will be there**; "Leaf" hosting a playgroup nobody runs is worse than no plan.
- iOS. The app won't show picks, so digest links must open the web page.
- Auto-approval, other boroughs, other audiences, and evenings for moms without kids.
- Fixing the `ScrapedEvent` duplicate and recurring-date problems. They affect the marketplace and Club Neighbor today and deserve their own fix.

---

## 15. Questions for Shawn

1. **Name.** "Moms with Toddlers" is specific and searchable; "Brooklyn Toddlers" includes everyone. This spec keeps Moms and welcomes others in the description.
2. **Price limit.** Is $35 for one adult and one toddler right?
3. **Review time.** Can you approve picks between Wednesday morning and Thursday 8 AM? If not, move the whole week by a day.
4. **The library.** Will you send the email asking Brooklyn Public Library for a feed or approved access? It supplied 172 of the 173 passing events, and its event search refuses scripts, so this has to be settled before building. If it says no, do you want to launch with the organizers alone?
5. **The four organizers.** Will you email them too? Permission settles the reuse question, and each one is a possible Leaf host.
