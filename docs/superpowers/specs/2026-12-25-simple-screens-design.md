# Simple screens for Masi and her customers

Status: approved 2026-12-25. Built in three parts: 1. new look and Today (built), 2. Money (built),
3. customer page (built). Still to do: simpler wording on the detailed screens under More.

## Why

The app is used by Masi, a neighbour who runs a home tiffin service, and by her customers.
None of them are technical. Customers tell Masi how many bhakri or tiffins they want, and she
writes it down. Today the app makes her fill in one form per room per meal, in accounting words
that are only partly translated.

**Success:** Masi records a meal for all rooms on one screen with one Save, and knows who owes
what without help. A customer opens the app and sees today's meal and what they owe.

## Goals

- One "Today" page that works like a notebook: every room, big − and + buttons, one Save.
- One "Money" page: who owes what, take a payment, make a bill.
- One page for customers.
- Gujarati first with small English below. A switch shows English only.
- Text at least 16px, main numbers at least 24px, tap targets at least 44px.

## Not included

- Ordering meals from the customer's phone. Customers tell Masi.
- A separate customer app, WhatsApp or SMS messages, or online payment.
- Changes to how bills, balances or sync are calculated (`ledger.ts`, server functions). The simple
  screens may add small helpers around them, listed under "Supporting work".

## It would be a failure if

- A pre-filled number became a charge without Masi tapping Save.
- Masi needed the detailed screens on a normal day.
- A tap silently did nothing, or an error appeared in technical words.

## Approaches considered

1. **New simple screens, detailed screens kept under More (chosen by the user).** Removes the
   repeated forms and leaves tested rules alone. Costs more work, and some things exist in both
   a simple and a detailed version.
2. **Tidy the current screens.** Quicker, but still one form per room per meal.
3. **Separate customer app.** Ruled out: two apps to install and maintain for one screen.

## Navigation

- Masi: `આજ · Today`, `પૈસા · Money`, `વધુ · More`, at the bottom of the screen. Opens on Today.
- Customer and member: no tabs, one page.
- Header: name, language switch, and a small offline notice. Sign out moves to More for Masi and
  to the bottom of the page for customers. Sync runs by itself; its button moves to More.

## Masi: Today

- Shows one meal at a time. It opens on the meal for the current time
  (`getDefaultMealTypeForTime`); large buttons switch between the active meals. The date is
  today, with a button to go back a day. Future dates are not possible.
- One row for each active room: name, − number +, and the unit (bhakri or tiffin).
- What the number starts at:
  - Meal already saved: the saved number, with a green tick.
  - Nobody has saved this meal and date yet: the regular schedule's number if one matches, else the
    room's last approved number for this meal before that date, in grey with "last time". Else 0.
  - Some rooms are already saved or cancelled for this meal: the remaining rooms start at 0, shown
    as "not taken". Without this, opening the page again to fix one room would charge a room that
    Masi had left at 0.
- Bhakri or tiffin comes from the saved entry, else the entry the number was copied from, else the
  business setting. The rate follows the unit. A room takes only one kind in a meal (the user said),
  so each row has one number. Tapping the word "bhakri" or "tiffin" on a row that is not saved yet
  switches it, and the app remembers it for that room through its last entry.
- Save stores every row in one go:
  - Unsaved row above 0: creates an approved entry for the room total.
  - Unsaved row at 0: stores nothing.
  - Saved row with a new number: updates the entry, keeping its unit, notes and original rate.
  - Saved row set to 0: cancels the entry, after one question listing the affected rooms.
  - Unchanged saved row: left alone.
  - Waiting meal sent by a customer: updated if changed, then approved. At 0 it is rejected.
- The Save button shows the total for each unit, for example "Save · 23 bhakri, 4 tiffin". Afterwards it shows a clear
  "Saved" message. If a room fails, the others stay saved and that row says what to do.
- Leaving the page, meal or date with changed numbers asks "Save first?".
- Meals split by member, and rooms with two entries for the same meal, show the number and open that
  meal's detailed form when tapped.
- Meals already on a bill show "On bill". Tapping one opens "Change to…". It says the bill stays
  as printed and the difference goes on the room's balance, then does it in one step.
- When a customer reported a mistake, a card at the top names the room, meal and date: "Room 101,
  lunch 24 Dec: 3, not 4?" or "Room 101 did not take lunch on 24 Dec?", with Yes and No. That row
  cannot be changed until she answers.
- No rooms yet: one large "Add first room" button.

## Masi: Money

- The large amount for a room is **everything it owes so far: its balance plus approved meals not on
  a finished bill yet**. The customer page shows the same number, so both always agree. Meals on an
  unfinished (draft) bill count as not billed.
- Top: total to collect, adding only rooms that owe, including closed rooms that still owe.
- One card for each room, highest first: "Owes ₹450", "Paid up", or "₹400 in advance". Small text
  below splits it: "Bill ₹150 · New meals ₹300".
- **Got money:** amount (starts at the full amount, empty when nothing is owed), Cash or UPI, Save.
  Uses `recordPayment` without choosing a bill, so the oldest bill is paid first and money for new
  meals comes off the next bill.
- If the customer already reported a payment, Got money first asks "Is this the ₹450 they
  reported?", so the same money is not counted twice.
- **Make bill:** shows the period, meals and total first, then "Make bill". The period starts at the
  oldest meal not billed yet and ends today. Always final, always includes the old balance. Hidden
  when there is nothing new to bill. Customers pay at different times (the user said), so she
  makes a bill whenever she wants. It is stored as monthly, which has no effect without fixed-price
  plans, and the simple screens show only its dates.
- Nobody pays a fixed price (the user said), so the simple screens have nothing for it. If old data
  has a plan for a room, that room opens the detailed bill form. An unfinished bill shows a "Finish bill" button.
- Payments reported by customers appear at the top as "Room 101 says they paid ₹450 by UPI",
  with "Yes, I got it" and "No".

## Masi: More

Large list: Rooms and people, Prices, Old meals, Bills and history, Regular schedule, Backup,
Change PIN, Language, Sync now, Sign out. These open today's detailed screens, reworded where
the text is technical.

## Customer page

- **Today:** each active meal with its number, or "Not entered yet".
- **You owe:** the same amount Masi sees, large, with the same small split below it.
- **I have paid:** amount (starts at the full amount), Cash or UPI, optional UPI reference. Then
  "Masi will check this" until she answers; a second report cannot be sent meanwhile. Shows
  Masi's UPI ID when set.
- **Something wrong?** on a saved meal: choose the right number, or "I did not take this".
  Uses the existing correction and cancellation requests. For a meal split by person, it asks for
  each person's number, so the split is kept.
- **Masi's answer** stays visible for the latest report: "Masi changed it to 3", "Masi kept 4",
  "Masi got your payment", "Masi did not get this payment".
- **Earlier meals and bills:** a simple list, closed at first.
- Members see the same page without the payment and mistake buttons. On a split meal they see their
  own number; on a room total they see the room's number.
- Messages, Change PIN, Language, Sync and Sign out at the bottom, for customers and members.
- Masi adds people and regular schedules for them. These leave the customer's phone (our call).

## Supporting work

- One repository method that lets the admin cancel an unbilled meal in one step with an audit record,
  and one that corrects or cancels a billed meal in one step using the existing request rules.
- A read-only bill preview built from `buildMealLines` and `billTotals`, and one shared function for
  "owes so far".
- The detailed meal form can be opened for one given entry.
- Both languages available at once for the Gujarati-with-English labels. Gujarati is the default
  unless this phone chose English.
- A test runner (Vitest) and `npm test`, since the project has none.

## Look

The user asked for a modern, attractive design across the whole app: sign-in, Masi's pages, the
customer page, and the detailed screens under More.

- Colour theme: **warm kitchen, chosen by the user** over a fresh blue version of today's colours.
  Cream page `#FFF8EE`, white cards, terracotta `#A8431F` for the main button and current tab,
  turmeric tint `#FDEBCB` for tiles and − / + buttons, dark brown text `#3A2116`, softer brown
  `#755B4C` for small text, borders `#F0DFC8`. The installed app's theme colours change to match.
- Solid, light backgrounds and white cards with soft rounded corners. The see-through glass effect
  goes, because it makes text harder to read.
- One strong colour, used for the main button and the current tab. Green only for paid or saved,
  red only for problems.
- Noto Sans Gujarati for Gujarati text, stored in the app so it also works offline.
- Food icons for each meal, and a coloured tile with the room number on each row.
- Small movements only: a number that bumps when tapped, a tick when saved. None for people who
  have reduced motion switched on.
- Text contrast of at least 4.5 to 1. Attractive never wins over readable.

## Words

| Now | English | Gujarati (needs checking) |
|---|---|---|
| Record Meal Entry | Today's meal | આજનું ભોજન |
| Outstanding | Owes / You owe | બાકી |
| Record Payment | Got money | પૈસા મળ્યા |
| Generate / Finalize Bill | Make bill | બિલ બનાવો |
| Pending | Waiting for Masi | માસી જોશે |
| Request Correction / Cancellation | Something wrong? | ભૂલ છે? |
| Submit Payment Details | I have paid | પૈસા ચૂકવ્યા |

All new text, including messages and errors, goes in `translations.ts` in both languages.
Someone who speaks Masi's Gujarati checks the wording before it goes live.

## Left to the builder

Component structure, exact spacing and choice of icons, within the Look section.

## How we know it works

- Automated checks of the Save rules above, and of the bill period and totals.
- In a phone-sized browser: Masi records lunch for 3 rooms, changes one, makes a bill and takes a
  payment; a customer sees the meal, reports a mistake and reports a payment.
- Masi tries it herself, without being told what to tap.
