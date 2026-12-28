# Plan ads: cheap Meta ads that fill hosted plans (V1 spec)

**Status:** draft for Shawn, 2026-12-28. Phase 0 (the read-only list) is built. No ads made, nothing spent.

**What it is:** each week Leaf picks up to three upcoming plans that have a real host, on admin-made calendars with enough followers. Each gets a small Instagram and Facebook ad near the venue. Shawn approves every ad. The goal is RSVPs that turn into people showing up.

**What it is not:** follower ads, ads for plan ideas or affinity-calendar picks (neither has a host), or an automatic spender.

**The most it can spend:** 3 plans × $20 = **$60 a week**, about $260 a month. Meta enforces each plan's limit, so a Leaf bug can't overspend it.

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
| **Shawn approves each ad** | It spends money and puts a host's name in public. |

---

## 2. Which plans qualify

All of these must be true when the ad is suggested. Everything except the date window and the open-spots minimum is checked again each day the ad runs.

**Calendar**
- `adminProvisioned === true`, public, not private, `memberCount` at or above the setting.
- Not switched off for ads (new `Groups.planAdsOff`), and not a calendar for residents of one building.
- Older admin calendars may lack `adminProvisioned`. The dry run lists likely misses, and an admin marks them.

**Host: a real person who will be there**

| Case | Counts? |
|---|---|
| `assignedHost` is set (a roster host accepted) | Yes |
| `hostUser` is a member who isn't the calendar's owner | Yes |
| `hostUser` or `user` is the calendar's owner | Only if an admin ticks "will be there" |
| Host cancelled and a replacement is being found (`awaitingReplacementHost`) | No |
| Interest group with no `hostUser` | No |
| Only a virtual host | No |

`displayHostUser` alone isn't enough. It falls back to `user`, which on an admin calendar can be the account that owns it rather than someone attending.

**Plan**
- Starts 6 to 12 days after the Monday it's suggested, so there's time to approve it and run four days of ads. Each Monday covers the following Sunday to Saturday. Not cancelled, a draft or a poll.
- At least 4 open spots.
- **Free to join in V1.** No ticket, split payment or outside booking.
- No host approval needed. Paying for a click that ends in "request sent" wastes it.
- A public venue. Place types that already earn Leaf points (`points-venue.js`) pass. Homes, lodging and typed-in addresses never do. Anything else is a question for the admin, because many real places were saved without a Google type.
- The venue isn't hidden until RSVP.
- Cannabis shops are flagged so an admin checks Meta's rules first.

**Ranking.** Put first the plans that are emptiest compared with their capacity, then soonest, then calendars not advertised in the last two weeks. At most one plan per calendar per week.

---

## 3. The weekly routine

| When | What happens |
|---|---|
| Monday | Leaf suggests up to 5 plans, each with ad copy, an image, a map circle, dates and a link |
| Monday or Tuesday | Shawn approves up to 3, edits the words or drops them |
| About 5 days before the plan | The ad starts. Leave a day for Meta's review. |
| Daily | Leaf re-checks each plan and flags any ad that should stop |
| The day before the plan | The ad ends |
| The day after the plan | Leaf records RSVPs, show-ups and cost |

**Stop an ad early when:**
- the plan is cancelled, moved, full, or loses its host (same day);
- it has spent $10† with no RSVPs;
- it has filled the spots it was meant to fill.

Never move an unspent budget to another plan automatically.

---

## 4. The ad

**Settings**

| Setting | Value |
|---|---|
| Campaign | One, named `Plans`, kept apart from `Birthday` |
| Ad set | One per plan, named with the plan ID |
| Goal | Traffic, optimized for link clicks |
| Budget | $20 lifetime†, 4 days, so $5 a day |
| Where | 2 miles† around the venue in dense areas, 5† elsewhere |
| Who | Ages 21+ if the venue is a bar or the plan involves alcohol, otherwise 18+. No interest targeting. |
| Placements | Instagram and Facebook, chosen by Meta |

Guides put Meta's floor near $5 a day for click goals. I couldn't confirm that on Meta's site, so read the account's real minimum from its [minimum budget endpoint](https://developers.facebook.com/docs/marketing-api/reference/minimum-budget) before the first ad.

**Two versions per plan, changing only the first line**

| | A: the plan | B: the host |
|---|---|---|
| First line | Board games at Clinton Hall, Thu 7 PM | Maya is hosting board games Thursday |
| Body | Free. Come on your own or bring a friend. Maya will meet you there. | Free, at Clinton Hall, 7 PM. Come on your own. |
| Button | Learn more | Learn more |

These are examples. Real ads use only facts on the plan. Never invent a headcount, "almost full" or a review.

**Images.** Use a photo the host or Leaf owns, an Unsplash photo, or a plain Leaf card with the title, day and place. Don't use the plan's image automatically: it may be a venue photo from Google, an imported Instagram post or a ticket site's artwork, which Leaf may not have the right to advertise with.

**Wording rule.** Meta's [personal attributes policy](https://transparency.meta.com/policies/ad-standards/objectionable-content/privacy-violations-personal-attributes/) bars ads that imply they know something about the reader. Describe the event, not the person.

| Don't | Do |
|---|---|
| Meet other Christians near you | Bible study and coffee, Tuesday 7 PM |
| Are you a lonely new mom? | Stroller walk in Prospect Park, Friday 10 AM |

**Host's permission (decided 2026-12-28: ask).** Ask each host once whether their first name, photo and hello video may appear in **paid ads**. Without a yes, use version A with no name.

The existing video tick box doesn't cover this:
- It says "Leaf can also post this on our own social accounts" (`socialConsent`, `host-offer-functions.js`). It mentions neither paid ads nor the host's name and photo.
- It's ticked by default, so a yes may be a box nobody touched.
- Only paid roster hosts see it. A member hosting their own plan is never asked.

Add a separate box beside it, **unticked** by default: "Leaf can use my first name, photo and video in paid ads for plans I host." Save the answer, date and wording version on the person, not the plan, so they're asked once. Show it to member hosts too. A host can change their mind at any time, and any running ad that shows them stops that day.

---

## 5. Counting what it buys

**The link:** `/org/<shareId>?plan=<planId>&src=ad-<planId>-a`

Don't use `/p/<planId>`. It redirects to the calendar and keeps only invite links' tags, so the ad's tag would be lost.

| Piece | Today | Needed |
|---|---|---|
| Follow from an ad | Works: `src` is saved as `GroupMembership.followSource` | Nothing |
| RSVP from an ad | **Lost.** The page sends a source only for a host's text invites (`i-…`) | Send the `ad-…` tag and save it on the RSVP as a new `adSource` field |
| Spend and clicks | `ads-analytics.js` reads Meta by campaign name | Ask for `Plans` instead of `Birthday` |
| RSVPs beside spend | That file only counts birthday parties | A plans version, matched on plan ID and version |

Don't put the tag in `rsvpSource`. Other filters rely on that field.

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

| Phase | Contents | Done when |
|---|---|---|
| **0. Dry run** | A read-only list of plans that would qualify over the next 4 weeks, with the reason each other plan failed | Shawn sees whether there are 3 a week worth advertising |
| **1. Count RSVPs, make ads by hand** | `adSource` on RSVPs, the ad permission box for hosts, the weekly suggestions with copy ready to paste, and the results table. Shawn makes each ad in Ads Manager. | 10 ads run and judged against §5 |
| **2. Leaf makes the ads** | On approval, Leaf creates the ad **paused**; a second tap starts it. Daily stop checks. | Two weeks with no wrong ad and no missed stop |
| **3. Only if it works** | Paid plans, more plans a week, optimizing for RSVPs | Decided from results |

**Don't build phase 2 unless phase 1 passes.** Three ads a week is a small manual job, and it proves the idea without giving Leaf permission to spend.

**Phase 2 needs:**
- A token with `ads_management`. Today's `META_ADS_TOKEN` is read-only; keep it for reports and store the new one separately. Meta's docs say [an app managing only its own ad account](https://developers.facebook.com/docs/marketing-api/get-started/authorization) can use standard access.
- A spending limit on the ad account, set by Shawn in Meta. It must leave room for the birthday ads, which use the same account.
- A `PlanAd` class (master-key only): plan, calendar, status, copy versions, budget, Meta IDs, who approved it and when, spend, and results.
- A server-side cap of $60 a week that refuses to create more, and an off switch that pauses every ad in the `Plans` campaign.

---

### Phase 0 result, 2026-12-28

Run it from `leaflets-server`: `node --env-file=.env scripts/plan-ads-dry-run.js`

| Follower minimum | Calendars | Ads, next 4 weeks | Ads, past 8 weeks |
|---|---|---|---|
| 30 | 3 | 3 | 4 |
| 50 | 2 | 2 | 2 |
| 100 | 1 | 0 | 0 |

- **There aren't 3 a week.** It's about one every two weeks, so phase 1's 10 ads would take months. Spend would be nearer $40 a month than $260.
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

**Still open**
1. **Your own plans.** When you or a Leaf account is the listed host, will someone always be there? If not, those plans stay out unless ticked.
2. **Paid plans.** Leave them out until free ones work?
