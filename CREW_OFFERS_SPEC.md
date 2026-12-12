# Crew offers: Leaf perks now, venue exclusives later

**V1 is Leaf perks:** an **Offers** section on every crew page (regular crews and birthday parties) with perks Leaf pays for itself. The first unlocks when 1 other person joins; the rest unlock from goals (nights, check-ins, new spots, new people, streaks). They work at any place, and are paid back after the night. No admin step before the night.

**Later:** venue exclusives (standing offers a venue agreed to) and perk requests (a crew asks Leaf to get them a deal at a place). Their design is kept below under **Later**, unchanged, so it's ready when Leaf perks have built the venue relationships.

**What it is not:** a coupon feed, a promise of a deal the venue hasn't agreed to, or a change to the weekly neighborhood deals (DEAL_SUGGESTIONS_SPEC.md).

**Builds on:**
- Check-ins (verified only), the iOS split-bill receipt, and host pay or Giftbit for payouts.
- The crew page's night card and Up next.
- Party deals (`crew-party.js` `cleanPartyDeal`, `PartyDealCard`): the one-off, Leaf-books version for birthday parties. They stay as they are.

---

## 1. Leaf perks: paid by Leaf, unlocked by what the crew does

Venue exclusives (see Later) depend on venues saying yes, so most crews would see none at first. **Leaf perks** are offers Leaf pays for itself, so every crew has something from day one. They're also how Leaf builds the venue relationships that later become exclusives.

**The first perk unlocks with crew size:** as soon as **at least 1 other person joins** the crew. So every real crew, a date-night pair included, gets one almost right away.

| Unlock | Perk |
|---|---|
| 1 other person joins the crew | **First round on Leaf**, up to $5 each |

**After that, perks unlock from a mix of things the crew does**, not from size. Each is a goal card with its own progress, and finishing any one unlocks a perk:

| Goal | Counts | Perk |
|---|---|---|
| **Nights:** meet 3 times | nights the crew met (at least 2 people checked in) | A treat on Leaf, up to $8 each |
| **Check-ins:** 10 check-ins | people × nights, from verified check-ins | First round on Leaf, up to $5 each |
| **New spots:** try 3 places you haven't been as a crew | nights at a place new to the crew | First round at the next new spot |
| **New people:** bring 2 new people to a night | first-time guests or new members who checked in | First round on Leaf |
| **Streak:** meet 3 months in a row | months with at least 1 night met | A treat on Leaf, up to $8 each |

- **Goals repeat.** Once a goal pays out, it starts again from zero (the next 3 nights, the next 10 check-ins, …).
- **Every crew can progress.** A date-night pair moves on nights, new spots and streaks; a big crew also moves fast on check-ins and new people. No goal needs a crew to be big.
- **Only real activity counts:** verified check-ins at the night's place, never RSVPs, so a goal can't be padded.

The goals, counts, perks and caps are settings (`LEAF_PERK_GOALS`), not code, so goals can be added or swapped (for example "plan a night in under a day", or "a night with everyone there") without a release.

**Locked and unlocked:**
- **The first perk**, before anyone has joined: "Invite 1 friend to unlock", with **Invite friends**.
- **A goal card** in progress shows what's left ("1 more night", "4 more check-ins", "1 more new spot") and a bar.
- **An unlocked card** shows **Use it**, which opens a list of the crew's upcoming nights (date, place or "Place being voted on", who's going). Pick one and confirm. A night that already has a perk is greyed out. With no night planned, the perk waits and the list says so.
- **Order in the carousel:** unlocked perks first, then goals closest to done.

**Using a Leaf perk (no admin before the night):**
1. **Use it** opens the list of upcoming nights; the member picks one, and the perk attaches to it, at whatever place the crew picks from their book. With no night planned, it waits for the next one. Nothing goes to the queue, and Leaf picks neither the place nor the time.
2. **At the night**, the night card says "First round's on Leaf, check in when you get there."
3. **After the night**, the planner uploads the receipt (the iOS split-bill receipt or a photo). Leaf pays the lesser of the receipt total and the cap × the people who checked in (the same "verified only" rule as host pay).
4. **Approval is automatic; sending is by hand (for now).** A claim that passes the checks is approved at once and shows in admin's **Leaf perks to pay** list. Someone sends it on the claimer's Venmo, Cash App, PayPal or Zelle (as host pay does today) and marks it paid, which texts them. Only flagged claims need a decision first: no check-ins, a typed total with no photo, a receipt from a different place, or sent more than a week late. Anything over the cap is simply capped.

Reimbursing after the night is why any place works: Leaf never has to pay or set up a venue in advance.

**Limits:**
- One Leaf perk used per crew per month (`LEAF_PERK_PER_MONTH`), whatever goal it came from. Extra unlocked perks wait for next month.
- A monthly program budget. When it's spent, the cards say "Back on the 1st".
- Only verified phone accounts count toward the first perk and toward every goal.
- An unused attached perk goes back to the crew if the night is cancelled.

**Fields:** a new `LeafPerk` per unlock: `crew`, `goal` (`first` | `nights` | `checkins` | `new_spots` | `new_people` | `streak`), `round` (which repeat of the goal), `cycle` (the night), `receipt` (a file), `receiptCents`, `checkedIn` (a number), `paidCents`, `state` (`attached` → `receipt_due` → `paid` | `flagged` | `expired`), `flags`.

**Cloud functions:**
- `crewOffers` also returns `leafPerks: [{ goal, perk, need, have, unlocked, available, attachedTo }]`, with progress computed from check-ins and nights.
- `useLeafPerk({ crewId | token, perkId, cycleId })` attaches it to the chosen night; `crewOffers` returns the upcoming nights for the list.
- `submitPerkReceipt({ perkId, file })` reads the total, checks it, and pays or flags.
- `adminResolvePerk({ perkId, pay: true | false, note })` for flagged ones only.

---

## 2. Texts

- **Perk unlocked** (push to the crew): "Your crew unlocked a Leaf perk for meeting 3 times: a treat on Leaf. Use it: link"
- **Almost there** (once, when a goal is 1 away): "One more new spot and your crew unlocks a first round on Leaf."
- **Day-of reminder**, when a perk is attached, adds one line: "First round's on Leaf tonight. Check in when you get there."
- **Morning after:** to the planner, "Send Leaf the receipt from last night to get the first round back: link"
- **Paid:** "Leaf sent you $30.00 for last night's first round."

---

## 3. Not in V1

- Paying venues directly for Leaf perks (prepaid tabs, virtual cards). V1 reimburses after the night.
- Venue exclusives and perk requests (see Later).
- Offers in the iOS app. The web crew page comes first; the app links to it.

---

## 4. Order of work

1. **Server:** the `LeafPerk` class, the goal settings and progress counters, `crewOffers` (perks only), `useLeafPerk`, `submitPerkReceipt` with its checks and flags, `adminResolvePerk`, the texts, and specs (the first perk, each goal's counting and repeat, the monthly limit, the payout math, flags).
2. **Admin:** perk payouts and flags in the Friend Mode queue.
3. **Web:** the perks and goals carousel on the crew page, the attached-perk night card, and receipt upload after the night.

---

## 5. Open questions

1. **The Leaf perk budget:** a monthly total, and whether the cap is $5 a person for the first round. It ties to the Club Neighbor pooled budget ($5/member/month), which isn't decided.
2. **How perks are paid out:** whatever host pay uses today, or Giftbit gift cards (approved Dec 10).
3. **Who gets a Leaf perk:** every crew monthly, or only a crew's first night (a way to get new crews started).
4. **Reading receipts:** read the total automatically (an LLM on the photo), or have the planner type it and keep the photo for flags.

---

## Later: venue exclusives and perk requests

Not in V1. Kept here as designed (Dec 12), to build once Leaf perks have Leaf groups regularly going to the same places.

**What it adds:**
- **Leaf exclusives:** standing offers a venue agreed to. A crew uses one by itself, with no one from Leaf involved.
- **Request a perk:** for places with no offer yet, a card with the place and a **Request a perk** button. No perk is named. Any member can request one, and the request goes to the Friend Mode queue for venue outreach.

**It builds on:**
- `cloud/friend-mode/venue-outreach-functions.js`: emails sent from Shawn's mailbox, the reply sweep, and `VenueOffer` rows read from replies.
- `cloud/spot-deal-research.js`: contacts per spot, and ideas for admin's email draft (never shown on a crew page).
- `adminCrewNudgeQueue` / `adminPartyNudgeQueue`: the Friend Mode queue.

### L1. Rules

1. **Nothing reads as an offer until a venue said yes and an admin confirmed it.** Crew pages never show a perk Leaf hasn't confirmed: a place without an offer just gets **Request a perk**, with no suggested perk.
2. **Standing offers show to every crew with that place**, only when the venue said the offer is open to any Leaf group. A one-off offer goes only to the crew that asked.
3. **Using a standing offer needs no admin.** The crew attaches it to a night, Leaf checks the conditions it can, and the crew claims it at the venue the way the venue asked for.
4. **Getting an offer is the only admin step:** sending the ask, and confirming what the venue said.
5. **Requests prefer a definite night.** A venue answers "8 people, Sat Dec 19, 8pm" more readily than "sometime".

### L2. Data

#### L2a. `VenueOffer`: new fields

Today the reply sweep writes `place` (a name), `address`, `text`, `conditions` (free text) and `standing`. Add:

| Field | Type | Notes |
|---|---|---|
| `location` | Pointer Location | The place, so it matches any crew's book. Set when an admin confirms. |
| `perk` | String | What they give, short: "Free round of shots", "Reserved section". |
| `minPeople` | Number | null = any size |
| `maxPeople` | Number | optional |
| `minSpendCents` | Number | shown as a condition only; Leaf can't check it |
| `days` | Array<Number> | 0–6, empty = any day |
| `fromTime`, `untilTime` | String | "17:00"; empty = any time |
| `validUntil` | Date | null = until withdrawn |
| `claim` | String | `pass` (show the Leaf pass) \| `code` (say or show a code) \| `link` (book through their link) |
| `code` | String | for `claim: code` |
| `bookingUrl` | String | for `claim: link` |
| `notice` | Number | hours ahead the venue wants a booking or heads-up; null = none |
| `scope` | String | `any_leaf_group` (standing: every crew) \| `this_crew` (one-off) |
| `status` | String | `read` (the AI read it from a reply) → `confirmed` (admin checked it, shows on crew pages) \| `retired` |
| `confirmedBy`, `confirmedAt` | Pointer, Date | |
| `uses` | Number | times attached to a night |

`standing` stays, and becomes `scope === 'any_leaf_group'` once an offer is confirmed. Rows the sweep writes start at `status: 'read'` and never reach a crew page without a confirm.

#### L2b. `DealRequest` (new)

| Field | Type | Notes |
|---|---|---|
| `crew` | Pointer Groups | |
| `location` | Pointer Location | a place in the crew's book |
| `note` | String \| null | optional "Anything specific?" from the member (max 140). Blank: Leaf asks what the venue can do for a group. |
| `night` | Object \| null | `{ date, time, people }` from the crew's next planned or set night at that place; null = open ask |
| `people` | Number | head count when there's no night: in-members, or the party size |
| `requestedBy` | Pointer _User | |
| `state` | String | `requested` → `asked` (outreach sent) → `offered` \| `declined` \| `no_reply` (14 days) \| `withdrawn` |
| `outreach` | Pointer VenueOutreach | set when the email goes out |
| `offer` | Pointer VenueOffer | set when the venue's answer is confirmed |

**Limits:**
- One open request per (crew, place). A second tap shows "Requested by Maya".
- At most 3 open requests per crew.
- No request for a place with no email or phone found, or for an address that opted out or bounced (`VenueOutreach` state).

#### L2c. No AI on the crew page

The crew page uses no AI: the request cards show what Leaf already has on each Location (name, kind, neighborhood, distance). The AI only helps admin, when drafting the venue email (spot research's ideas and contacts, as for party deals today), so it runs per request, not per place shown.

### L3. Crew page: the Offers section

It shows on a crew's page when the book has places. Parties show it to the planner only. Regular crews show it to every member.

**Order:**
1. **Confirmed offers** at the crew's places, best first: ones whose conditions the next night already meets. Each card is labeled **LEAF EXCLUSIVE** and shows the perk, a ✓ / ! line per condition against the next night, and **Use it for Sat Dec 19**.
2. **Requests in progress:** "Requested by Jordan · For Fri Dec 18 · about 8 people", with a progress bar and a live status line ("Leaf asked them yesterday · waiting on their answer"), the same as the party-page deal tracker.
3. **Request a perk:** a horizontal carousel, one card per book place with no confirmed offer and no open request. On each card:
   - **First line:** the name, and an outlined **Request a perk** button.
   - **Under it:** kind · neighborhood · distance. No tags.

   The card names no perk. Under the carousel: "Leaf's team reaches out to the venue for you. Leaf exclusives are offers the venue agreed to for Leaf groups."

**The request sheet** ("Request a perk at Scottadito") has three parts:
- **Anything specific? (optional):** a free-text box. Blank means Leaf asks what they can do for a group.
- **Which night:** the crew's next night at that place, picked by default ("Sat Dec 19, 8pm · your next night"), or "No night yet" (Leaf asks about Thu–Sat nights for a group).
- **How many:** a − / + stepper, defaulting to the night's RSVPs, else the members who are in.

The button is **Request a perk**, and under it: "We'll text you and Maya when they answer."

**Who's told:** the requester, and the crew's creator if that's someone else, get a text when the state becomes `offered` or `declined`. `no_reply` is shown on the page only.

### L4. Using a standing offer (no admin)

1. **Attach it.** On a night that's planned or set at an offer's place, the night card shows **Use the offer: free round at Charm Bar**. One tap → `useStandingOffer({ cycleId, offerId })`.
2. **Check the conditions.** Leaf checks what it can, live:
   - **People:** going vs `minPeople`. "6 going, this needs 8."
   - **Day and time:** the night vs `days`, `fromTime` and `untilTime`.
   - **Booking notice:** "Book by Thu 8pm."
   - **Spend:** shown as "Needs a $300 minimum". Leaf can't check it.

   A miss shows as a warning. The offer stays attached, and the crew can fix it before the night.
3. **The pass,** once the night is set. The night card, the day-of reminder text and Add to calendar carry:
   - the perk and the conditions
   - the code (`claim: code`) or the booking link (`claim: link`)
   - "Leaf group · Maya's crew · 8 people · Sat Dec 19, 8pm"

   For `claim: pass`, the card has a **Show at the door** view: big type, the crew name, the perk, the date, and a timestamp that keeps running so a screenshot from another night is easy to tell apart.
4. **Venue heads-up (optional, off in V1).** A venue can ask to be told before a Leaf group arrives. That would be an automatic email from Shawn's mailbox, so it needs its own approval before it's switched on. In V1 the conditions just say "Book ahead and mention Leaf" when `notice` is set.

Afterwards, the morning-after recap asks the planner: "Did Charm Bar give you the free round? Yes / No". A No is flagged in the queue. Two Nos retire the offer until an admin checks it.

### L5. Admin: Friend Mode queue

A third list, **Deal requests**, next to parties and crews with no first night:
- **Grouped by venue.** "Charm Bar · 3 crews asking · nights Dec 19, Dec 20, open."
- **Draft email** uses `adminVenueOutreachDraft` with the nights, head counts and any member notes filled in, plus spot research's ideas for what to ask (admin's draft only). A grouped draft asks about all of them at once: "Three Leaf groups want to come in over the next two weeks…". Sending sets each request to `asked`.
- **Replies** come in through the sweep as today. The AI-read `VenueOffer` shows beside the request with a **Confirm offer** form: perk, conditions, claim, scope. It's pre-filled from what was read. An admin checks it, fixes it and confirms. Confirming sets the requests to `offered` and texts the crews.
- **Declined / no reply** close the requests. `no_reply` happens automatically after 14 days.

On a place's page in admin, **Offers** lists all its offers, confirmed and retired, with uses and No reports.

### L6. Cloud functions

| Function | Who | What |
|---|---|---|
| `crewOffers({ crewId \| token })` | member | The section: confirmed offers at book places (with a conditions check against the next night), open requests, asks |
| `requestDeal({ crewId \| token, locationId, note?, cycleId?, people? })` | member | Makes a `DealRequest`, enforcing the limits |
| `withdrawDealRequest({ requestId })` | requester or creator | `withdrawn` |
| `useStandingOffer({ cycleId, offerId })` | member | Attaches a confirmed offer to a night at its place; returns the conditions check |
| `dropStandingOffer({ cycleId })` | member | Detaches it |
| `adminDealRequestQueue()` | master | The grouped list |
| `adminConfirmVenueOffer({ offerId, fields, requestIds })` | master | Fills the structured fields, `status: confirmed`, closes the requests, texts the crews |
| `adminRetireVenueOffer({ offerId, note })` | master | `retired` |

The cycle view gets `offer: { perk, conditions, claim, code?, bookingUrl?, check: { ok, misses[] } } | null`.

### L7. Texts

- **`dealRequestOffered`:** "Charm Bar said yes: a free round for your group of 8 on Sat Dec 19. It's on your crew page: link"
- **`dealRequestDeclined`:** "Charm Bar can't do a deal that night. Your plan is still on, and Leaf will keep asking around."
- **Day-of reminder**, when an offer is attached, adds one line: "Show your Leaf pass at Charm Bar for the free round."

### L8. Not yet
- Automatic heads-up emails to venues (§L4.4).
- Venues entering their own offers.

### L9. Order of work
1. **Server:** the `VenueOffer` fields and `status`, `DealRequest`, the functions in §L6, the texts, and specs (limits, conditions check, scope).
2. **Admin:** the Deal requests list, the grouped draft, and the Confirm offer form.
3. **Web:** confirmed offers, requests in progress, the Request a perk carousel, the request sheet, and on the night card the use-offer button, the check and the pass.
4. **Recap question** and No reports.

### L10. Open questions
1. Who sees the Offers section on a regular crew: every member (as proposed), or the creator only?
2. Should **Request a perk** be allowed with no night at all, or nudge the crew to plan a night first? It's proposed as allowed, with a "No night yet" option.
3. Should a confirmed standing offer also show on crews that don't have that place in their book yet, as a reason to add it? It's proposed as no in V1.
