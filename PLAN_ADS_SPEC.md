# Plan ads: cheap Meta ads that fill hosted plans (V1 spec)

**Status, 2026-12-29:** automatic ads are built and deployed, but can't make an ad until Meta access is finished (§7) and the ad account has $20 of room. Five ads were made by hand first. RSVP tracking is live.

**What it is:** every hour Leaf looks for upcoming plans that have a real host, on admin-made calendars with enough followers. It makes each one a small Instagram ad near the venue, up to three a week. Nobody approves an ad first. The goal is RSVPs that turn into people showing up.

**What it is not:** follower ads, ads for plan ideas or affinity-calendar picks (neither has a host).

**The most it can spend:** $20 a plan, and at most 3 automatic ads starting in any 7 days, so about **$60 a week**. Meta enforces each ad's $20. Leaf enforces the 3. Ads made by hand use up those spots but aren't stopped by them.

Dollar amounts and cut-offs marked † are starting guesses. Reset them after the first 10 ads.

---

## 1. Decisions

| Decision | Why |
|---|---|
| **Start at 30 followers** | The host board already uses this test: `adminProvisioned` and at least `MARKETPLACE_MIN_FOLLOWERS` (30). Make it a separate setting, `PLAN_ADS_MIN_FOLLOWERS`, so changing one doesn't change the other. |
| **All admin-made calendars, not only neighborhood ones** | The host board also requires `orgType === 'neighborhood'`. Ads don't, because the request is for all admin calendars. |
| **One ad set per plan, with a $20 lifetime budget and an end date** | Meta stops it on its own. It also allows a small circle around that venue. |
| **Buy link clicks, not RSVPs, at first** | Optimizing for a result is commonly said to need about 50 a week per ad set. Twenty dollars won't get near that. |
| **No Meta Pixel on plan pages in V1** | Leaf can count RSVPs from its own link tag. Plan and calendar addresses can reveal faith, health or other private interests (§6). |
| **No approval before an ad runs** (Shawn, 2026-12-29; replaces "Shawn approves each ad") | What a person used to confirm is now looked up or refused: Google must agree about the venue, and a plan that needs any other confirmation gets no ad. |

---

## 2. Which plans qualify

All of these must be true when Leaf makes the ad. While it runs, Leaf checks again every 15 minutes, apart from the follower and open-spots minimums, the date window and the Google check.

**Calendar**
- `adminProvisioned === true`, public, not private, `memberCount` at or above the setting.
- Not switched off for ads (`Groups.planAdsOff`). Set it on any calendar for residents of one building: Leaf doesn't detect those.
- Older admin calendars may lack `adminProvisioned`. The dry run lists likely misses, and an admin marks them. Until then they get no ads.

**Host: a real person who will be there**

| Case | Counts? |
|---|---|
| `assignedHost` is set (a roster host accepted) | Yes |
| `hostUser` is a member who isn't the calendar's owner | Yes |
| `hostUser` or `user` is the calendar's owner | No. Nobody is there to confirm they'll attend. |
| A business hosts | No, for the same reason |
| Host cancelled and a replacement is being found (`awaitingReplacementHost`) | No |
| Interest group with no `hostUser` | No |
| Only a virtual host | No |

`displayHostUser` alone isn't enough. It falls back to `user`, which on an admin calendar can be the account that owns it rather than someone attending.

**Plan**
- Made up to 7 days before the plan starts, and only if the ad can run for at least 2 days. Not cancelled, a draft or a poll.
- At least 4 open spots.
- **Free to join in V1.** No ticket, split payment or outside booking.
- No host approval needed. Paying for a click that ends in "request sent" wastes it.
- A public venue. Homes, lodging and typed-in addresses never qualify.
- **Google agrees about the venue:** a matching name, open, a public place, the pin within 200 m (1 km for parks and campuses), and the same street number. This is checked before the ad is made. If Google disagrees, Leaf asks again daily, or at once when the plan or venue changes.
- The venue isn't hidden until RSVP.
- Not a cannabis shop.

**Order.** Soonest first. When 3 ads already start within 7 days of it, a plan waits, and gets its ad if a spot opens in time.

**Not built:** emptiest plans first, a rest for calendars advertised recently, and at most one plan per calendar per week. One busy calendar can take all three spots.

---

## 3. What happens, and when

| When | What happens |
|---|---|
| Every hour, at :10 | Leaf makes an ad for each plan that qualifies, up to 3 a run (`createPlanAds`) |
| Up to 7 days before the plan | The ad is made, which leaves time for Meta's review |
| 5 days before | The ad starts |
| Every 15 minutes | Leaf stops any ad that shouldn't run, and restarts it once that's fixed (`syncPlanAds`) |
| The day before | The ad ends |
| The day after | **Not built:** record RSVPs, show-ups and cost |

**Shawn gets a text** when a plan that qualifies can't have an ad (once per reason), when Meta rejects one, or when a job fails.

**To stop everything,** turn off the `Plans` campaign in Ads Manager. Its ads stop, and Leaf makes no new ones. To stop one ad, pause it there: Leaf never restarts an ad a person paused, and never makes that plan another.

**Leaf stops an ad when:**
- the plan is cancelled, moved, full, or loses its host;
- the plan stops qualifying, for example it starts charging or hides its venue;
- the plan's ads pass $20 in all.

**Not built:** stopping an ad that has spent $10† with no RSVPs.

Never move an unspent budget to another plan automatically.

---

## 4. The ad

**Settings**

| Setting | Value |
|---|---|
| Campaign | One, named `Plans`, kept apart from `Birthday` |
| Ad set | One per plan, ever, named with the plan ID |
| Goal | Traffic, optimized for link clicks |
| Budget | $20 lifetime† over 2 to 4 days, usually 4, so $5 a day |
| Where | 2 miles† around the venue |
| Who | Ages 21+ if the venue is a bar or the plan involves alcohol, otherwise 18+. No interest targeting, though Meta may choose who sees it within those limits (Advantage+ audience is on). |
| Placements | Instagram on phones: feed, profile, stories, reels and search |

Meta accepted $20 over 4 days on the five handmade ads, so $5 a day is above its minimum.

**Leaf makes version A only.** Version B waits for the host's permission below.

| | A: the plan | B: the host |
|---|---|---|
| First line | Board games at Clinton Hall, Thu 7 PM | Maya is hosting board games Thursday |
| Body | Free. Come on your own or bring a friend. A host will be there to meet you. | Free, at Clinton Hall, 7 PM. Come on your own. |
| Button | Learn more | Learn more |

These are examples. Leaf's ads use only facts on the plan: the title, day, time, venue and street, "Free to join", 21+ where it applies, and that a host will be there. The plan's description is never shown, because nobody reads the ad before it runs. It's only checked for alcohol, to set 21+. Never invent a headcount, "almost full" or a review.

**The title is used as written.** Nothing screens it for a host's name or for wording that breaks the rule below, so check titles when plans are made, most of all on the calendars in §6.

**Images.** The plan's photo when it comes from Unsplash, whose licence allows ads. Otherwise a plain Leaf card with the title, day and place. Any other photo may belong to a venue, Google or a ticket site.

**Wording rule.** Meta's [personal attributes policy](https://transparency.meta.com/policies/ad-standards/objectionable-content/privacy-violations-personal-attributes/) bars ads that imply they know something about the reader. Describe the event, not the person.

| Don't | Do |
|---|---|
| Meet other Christians near you | Bible study and coffee, Tuesday 7 PM |
| Are you a lonely new mom? | Stroller walk in Prospect Park, Friday 10 AM |

**Host's permission (decided 2026-12-28: ask; not built).** Ask each host once whether their first name, photo and hello video may appear in **paid ads**. Without a yes, use version A with no name.

The existing video tick box doesn't cover this:
- It says "Leaf can also post this on our own social accounts" (`socialConsent`, `host-offer-functions.js`). It mentions neither paid ads nor the host's name and photo.
- It's ticked by default, so a yes may be a box nobody touched.
- Only paid roster hosts see it. A member hosting their own plan is never asked.

Add a separate box beside it, **unticked** by default: "Leaf can use my first name, photo and video in paid ads for plans I host." Save the answer, date and wording version on the person, not the plan, so they're asked once. Show it to member hosts too. A host can change their mind at any time, and any running ad that shows them stops that day.

---

## 5. Counting what it buys

**The link:** `/org/<shareId>?plan=<planId>&src=ad-<planId>-a`

Use this link rather than `/p/<planId>`. Since 2026-12-29, `/p/` keeps the ad's tag when it redirects to a calendar, but it's an extra hop, and a plan with no calendar shows its own RSVP form there, which doesn't save the tag.

| Piece | Today | Needed |
|---|---|---|
| Follow from an ad | Works: `src` is saved as `GroupMembership.followSource` | Nothing |
| RSVP from an ad | **Works, live since 2026-12-29.** The calendar page keeps the `ad-…` tag for the visit and sends it with the RSVP, which saves it as `EventNotification.adSource`. Includes waitlisted RSVPs and ones waiting for approval. | Confirm it on the first real RSVP from an ad |
| Spend and clicks | `ads-analytics.js` reads Meta by campaign name | Ask for `Plans` instead of `Birthday` |
| RSVPs beside spend | That file only counts birthday parties | A plans version, matched on plan ID and version |

Don't put the tag in `rsvpSource`. Other filters rely on that field.

**The tag names the ad, not the plan they joined.** Someone who taps one plan's ad and RSVPs to another plan on the same calendar during that visit still carries the first ad's tag. When counting, report RSVPs to the advertised plan separately from RSVPs to other plans.

**Not tagged:** paid tickets, and RSVPs made in the app or on `/me`. V1 ads are for free plans, so paid tickets don't matter yet.

Count a person once per plan, across linked accounts. Leave out the host, admins and anyone who already followed the calendar. Someone who clicks on a phone and RSVPs later on a laptop won't be counted, so real results run slightly higher.

**Judge after 10 ads (about $200)**

| Measure | Keep going | Change something | Stop |
|---|---|---|---|
| Cost per RSVP from a new person | Under $5† | $5–12† | Over $12† |
| Those RSVPs who show up | 50%+† | 30–50%† | Under 30%† |
| Cost per new person who shows up | Under $10† | $10–25† | Over $25† |

**The number that decides is cost per new person who shows up.** Cheap RSVPs from people who don't come hurt the host.

If clicks are cheap but RSVPs are rare, fix the plan page before buying more clicks. If clicks are dear, change the image or first line.

---

## 6. Sensitive calendars

Some calendars suggest faith, health, sexuality, ethnicity or family situation. For these:
- keep to plain event wording;
- never build a Meta audience from followers or RSVPs;
- never add the pixel, because the page address alone could reveal the interest.

Leaf never uploads follower or guest lists to Meta for any calendar in V1.

If the pixel is wanted later for ordinary calendars, load it only for people arriving from an ad, send no plan or calendar names, and update the privacy policy first.

---

## 7. What to build

| Phase | Contents | State, 2026-12-29 |
|---|---|---|
| **0. Dry run** | A read-only list of plans that would qualify, with the reason each other plan failed | Done |
| **1. Count RSVPs, make ads by hand** | `adSource` on RSVPs; ads made in Ads Manager | Tracking is live and five ads are made. The host permission box and results table aren't built. |
| **2. Leaf makes the ads** | Makes, stops and restarts ads without approval | Deployed; waiting on Meta access. Brought forward before phase 1's 10 ads were judged. |
| **3. Only if it works** | Paid plans, more plans a week, optimizing for RSVPs | Decided from §5's results |

**Before Leaf can make its first ad (Shawn):**
- Connect the @joinleaf Instagram profile to the ad account.
- Publish the Meta app behind the token. Meta may show another block after these.
- Leave $20 of room under the account's spending limit for each new ad. Raise it in small steps: resetting the amount spent frees the whole limit at once. Birthday ads use the same account.

**How it's built** (`leaflets-server`)
- `plan-ads-rules.js` holds the rules and words, `plan-ads-create.js` makes ads, `plan-ads-sync.js` stops and restarts them, and `plan-ads-image.js` draws the pictures.
- `META_ADS_WRITE_TOKEN` makes changes. `META_ADS_TOKEN` stays read-only, for reports.
- `PlanAd` (master-key only) has one row per ad: the plan, Meta IDs, what the ad promised, and why it was stopped or not made.
- The 3-a-week limit is `PLAN_ADS_PER_WEEK`. It counts every ad in the `Plans` campaign by start date. Deleting an ad in Ads Manager frees its spot; pausing doesn't.

---

### Phase 0 result, 2026-12-28

Run it from `leaflets-server`: `node --env-file=.env scripts/plan-ads-dry-run.js`

| Follower minimum | Calendars | Ads, next 4 weeks | Ads, past 8 weeks |
|---|---|---|---|
| 30 | 3 | 3 | 4 |
| 50 | 2 | 2 | 2 |
| 100 | 1 | 0 | 0 |

- **There aren't 3 a week.** It's about one every two weeks, so 10 ads would take months. Spend would be nearer $40 a month than $260.
- Only 7 calendars are marked admin-made, and 3 have 30 followers.
- The Upper West Side calendar (146 followers) had no plan that qualified. 8 of its 10 plans hide the venue until RSVP.
- Counts include plans that still need an admin to confirm the venue. Looking back uses today's follower and RSVP counts.

---

## 8. Affinity calendars

Moms with Toddlers, Brooklyn can use this once it has 30 followers **and** a plan with a real host. Its weekly picks are other people's events with no Leaf host, so they are never advertised here. See `AFFINITY_CALENDARS_SPEC.md` §14.

---

## 9. Decisions and open questions

**Decided by Shawn, 2026-12-28**
- Start at $20 a plan and 30 followers.
- Ask hosts for their first name and photo.

**Decided by Shawn, 2026-12-29**
- Leaf makes ads without approval.
- At most 3 automatic ads start in any 7 days.
- Ads don't show the plan's description.

**Still open**
1. **Your own plans.** When you or a Leaf account is the listed host, will someone always be there? Until that's settled, those plans get no ads.
2. **Paid plans.** Leave them out until free ones work?
3. **One plan per calendar a week.** Should the automatic job enforce it?
