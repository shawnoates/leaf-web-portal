# Crew offers: standing venue offers and deal requests, V1 spec

**What it is:** an **Offers** section on every crew page (regular crews and birthday parties) for the places in the crew's book.
- **Confirmed offers:** standing offers a venue agreed to. A crew uses one by itself, with no one from Leaf involved.
- **Request a perk:** for places with no offer yet, a card with the place and a **Request a perk** button. No perk is named. Any member can request one, and the request goes to the Friend Mode queue for venue outreach.

**What it is not:** a coupon feed, a promise of a deal the venue hasn't agreed to, or a change to the weekly neighborhood deals (DEAL_SUGGESTIONS_SPEC.md).

**Builds on:**
- `cloud/friend-mode/venue-outreach-functions.js`: emails sent from Shawn's mailbox, the reply sweep, and `VenueOffer` rows read from replies.
- `cloud/spot-deal-research.js`: contacts per spot, and ideas for admin's email draft (never shown on a crew page).
- `adminCrewNudgeQueue` / `adminPartyNudgeQueue`: the Friend Mode queue.
- Party deals (`crew-party.js` `cleanPartyDeal`, `PartyDealCard`): the one-off, Leaf-books version for birthday parties. They stay as they are.

---

## 1. Rules

1. **Nothing reads as an offer until a venue said yes and an admin confirmed it.** Crew pages never show a perk Leaf hasn't confirmed: a place without an offer just gets **Request a perk**, with no suggested perk.
2. **Standing offers show to every crew with that place**, only when the venue said the offer is open to any Leaf group. A one-off offer goes only to the crew that asked.
3. **Using a standing offer needs no admin.** The crew attaches it to a night, Leaf checks the conditions it can, and the crew claims it at the venue the way the venue asked for.
4. **Getting an offer is the only admin step:** sending the ask, and confirming what the venue said.
5. **Requests prefer a definite night.** A venue answers "8 people, Sat Dec 19, 8pm" more readily than "sometime".

---

## 2. Data

### 2a. `VenueOffer`: new fields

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

### 2b. `DealRequest` (new)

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

### 2c. No AI on the crew page

The crew page uses no AI: the request cards show what Leaf already has on each Location (kind, neighborhood, distance, good for groups, takes reservations, price). The AI only helps admin, when drafting the venue email (spot research's ideas and contacts, as for party deals today), so it runs per request, not per place shown.

---

## 3. Crew page: the Offers section

It shows on a crew's page when the book has places. Parties show it to the planner only. Regular crews show it to every member.

**Order:**
1. **Confirmed offers** at the crew's places, best first: ones whose conditions the next night already meets. Each card shows the perk, a ✓ / ! line per condition against the next night, and **Use it for Sat Dec 19**.
2. **Requests in progress:** "Requested by Jordan · For Fri Dec 18 · about 8 people", with a progress bar and a live status line ("Leaf asked them yesterday · waiting on their answer"), the same as the party-page deal tracker.
3. **Request a perk:** a horizontal carousel, one card per book place with no confirmed offer and no open request. On each card:
   - **First line:** the name, and an outlined **Request a perk** button.
   - **Under it:** kind · neighborhood · distance.
   - **Tags** from the Location: "Good for groups", "Takes reservations", price, and kind-specific ones like "Group lanes".

   The card names no perk. Under the carousel: "Leaf's team reaches out to the venue for you. Offers marked confirmed are ones the venue agreed to."

**The request sheet** ("Request a perk at Scottadito") has three parts:
- **Anything specific? (optional):** a free-text box. Blank means Leaf asks what they can do for a group.
- **Which night:** the crew's next night at that place, picked by default ("Sat Dec 19, 8pm · your next night"), or "No night yet" (Leaf asks about Thu–Sat nights for a group).
- **How many:** a − / + stepper, defaulting to the night's RSVPs, else the members who are in.

The button is **Request a perk**, and under it: "We'll text you and Maya when they answer."

**Who's told:** the requester, and the crew's creator if that's someone else, get a text when the state becomes `offered` or `declined`. `no_reply` is shown on the page only.

---

## 4. Using a standing offer (no admin)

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

---

## 5. Admin: Friend Mode queue

A third list, **Deal requests**, next to parties and crews with no first night:
- **Grouped by venue.** "Charm Bar · 3 crews asking · nights Dec 19, Dec 20, open."
- **Draft email** uses `adminVenueOutreachDraft` with the nights, head counts and any member notes filled in, plus spot research's ideas for what to ask (admin's draft only). A grouped draft asks about all of them at once: "Three Leaf groups want to come in over the next two weeks…". Sending sets each request to `asked`.
- **Replies** come in through the sweep as today. The AI-read `VenueOffer` shows beside the request with a **Confirm offer** form: perk, conditions, claim, scope. It's pre-filled from what was read. An admin checks it, fixes it and confirms. Confirming sets the requests to `offered` and texts the crews.
- **Declined / no reply** close the requests. `no_reply` happens automatically after 14 days.

On a place's page in admin, **Offers** lists all its offers, confirmed and retired, with uses and No reports.

---

## 6. Cloud functions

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

---

## 7. Texts

- **`dealRequestOffered`:** "Charm Bar said yes: a free round for your group of 8 on Sat Dec 19. It's on your crew page: link"
- **`dealRequestDeclined`:** "Charm Bar can't do a deal that night. Your plan is still on, and Leaf will keep asking around."
- **Day-of reminder**, when an offer is attached, adds one line: "Show your Leaf pass at Charm Bar for the free round."

---

## 8. Not in V1

- Automatic heads-up emails to venues (§4.4).
- Venues entering their own offers.
- Paid or Leaf-subsidized offers. The Club Neighbor pooled budget is a separate decision.
- Offers in the iOS app. The web crew page comes first; the app links to it.

## 9. Order of work

1. **Server:** the `VenueOffer` fields and `status`, `DealRequest`, the functions in §6, the texts, and specs (limits, conditions check, scope).
2. **Admin:** the Deal requests list, the grouped draft, and the Confirm offer form.
3. **Web:** the Offers section (confirmed offers, requests in progress, the Request a perk carousel), the request sheet, and on the night card the use-offer button, the check and the pass.
4. **Recap question** and No reports.

## 10. Open questions

1. Who sees the Offers section on a regular crew: every member (as proposed), or the creator only?
2. Should **Request a perk** be allowed with no night at all, or nudge the crew to plan a night first? It's proposed as allowed, with a "No night yet" option.
3. Should a confirmed standing offer also show on crews that don't have that place in their book yet, as a reason to add it? It's proposed as no in V1.
