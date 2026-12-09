# Speaker run sheet — 30 minutes, one browser tab

**Talk:** *Data-Driven Solutions: how GeoAI answers Where? and What?*
**Site:** `site/index.html` (or the deployed URL) — press `P` for presenter mode, `→` to advance.
**Setup before you start:** open `#/overview`, press `F` for fullscreen if your browser has it,
zoom to 110%, close every other tab. The site needs no network — turn the wifi off in front of them
if you want the point to land.

Presenter mode hides the side panels and shows one caption line per step, large type. There are
**8 steps**; the arrows drive them in brief order. If a question derails you, `Esc` exits presenter
mode and you can free-roam the routes, then press `P` again to resume from where you were.

---

## Timing table

| Min | Step | Lens / route | What you do |
|---|---|---|---|
| 0:00–2:00 | — | `#/overview` | Open cold. No slides. Ask the room the question. |
| 2:00–5:00 | 1 | Retail | "Where would you open a shop?" |
| 5:00–8:00 | 2 | Transport | Same city, new question. |
| 8:00–11:30 | 3 | Health | Walk time, not distance. |
| 11:30–15:00 | 4 | Floods | The lens that admits it is a model. |
| 15:00–18:00 | 5 | Agriculture | The mapping-gap lens. |
| 18:00–20:30 | 6 | Schools | Where the purple is. |
| 20:30–23:00 | 7 | Growth | Twenty years in one colour ramp. |
| 23:00–26:00 | 8 | Try it | Hand the room the controls. |
| 26:00–30:00 | — | `#/careful` → `#/start` | Confidence, ethics, five moves, QR. |

---

## 0:00 — Open cold (2 min)

Do **not** introduce the tool first. Ask:

> "Hands up if you have ever been told a project is going 'where the data says the need is'.
> Keep it up if anyone showed you the data."

Let the hands drop. Then: *"That's the whole talk. Every lens here is one of those decisions, and
every lens tells you what it can't see."*

Show `#/overview` — the four stat pills and the retail decision card on the map.

---

## Step 1 — Retail (3 min) · `1`

> **Say:** "Where would you open a shop? GeoAI answers 'where' from open data — and admits what it
> cannot see."

- Point at the golden cells: **2,332 mapped shops**, clustered where retail already is.
- Then the honesty turn: *"This is where shops are **mapped**. An informal stall that nobody
  surveyed is invisible. Density shows where retail is, not where demand is."*
- Read the action line off the card: count foot traffic for one hour on two different days before
  renting anywhere. *"The map ranks sites; the pavement prices them."*

## Step 2 — Transport (3 min) · `2`

> **Say:** "Same city, new question: who can reach a matatu stage? Watch the blue change your
> answer."

- **447 mapped stages/stops/platforms.** Pale cells are not necessarily unserved — they may be
  unmapped.
- The number that matters: *"Two stops can look identical on this map while one has forty matatus
  an hour and the other four. Route frequency is not open data."*

## Step 3 — Health (3.5 min) · `3`

> **Say:** "Who lives an hour's walk from a clinic? Walk time, not distance, decides."

- This is a **network** walk time — Dijkstra over the mapped foot network at 4.8 km/h, not a circle
  on a map. **1,012 facilities.**
- Ask: *"Who in this room lives more than thirty minutes from a clinic? Now who lives more than
  thirty minutes from a *mapped* clinic?"*
- Caveat out loud: a pharmacy that closed last year still counts, and walk time assumes the path is
  passable — flooding changes that daily.

## Step 4 — Floods (3.5 min) · `4`

> **Say:** "Modelled river flooding. It cannot see a blocked drain — that is exactly why you ask
> how confident we are."

- **248 cells** with modelled 1-in-100-year river depth > 0, holding **8,444 residents** and **44
  buildings**.
- This is the teaching lens. GLOFAS is a **global** model at ~90 m. Nairobi's worst floods are flash
  floods from blocked drains and short intense storms — *"this layer cannot see them. Teal means the
  model says river flood is possible. It never means this plot is safe."*
- Say the confidence word: **low**. Then: *"Low confidence is not a reason to throw the map away.
  It's a reason to go and ask the drainage department a question."*

## Step 5 — Agriculture (3 min) · `5`

> **Say:** "Where is land actually farmed? Only 159 cells here — mapping is the gap — and greenness
> is county-wide, not per field."

- Two resolutions stacked: **799 cells** with mapped farmland/green land use, of which **159** are
  farmland only. Blank means *not mapped*, not *not farmed*.
- The county NDVI trend line: 25 years, latest **2026-11-11**, Nairobi **−8.1%** against its own
  long-term average.
- *"A dip here is a question to ask, not a crop failure. NDVI cannot tell maize from bush and says
  nothing about yield."*
- The Rotary hook: *"Take the largest mapped farm cluster and walk it in the dry season. If the
  ground contradicts the map, fixing the map is the project."*

## Step 6 — Schools (2.5 min) · `6`

> **Say:** "Children far from any mapped school — the purple is where advocacy starts."

- **2,263 mapped schools/colleges/universities**, walk-time to the nearest of any level.
- Caveat: population is the 2020 model; children are not counted separately, and a nearby school
  with no space is still "nearby".
- Action: cross the dark-purple cells with the local education officer's enrolment list. Where both
  agree, the classroom case writes itself.

## Step 7 — Growth (2.5 min) · `7`

> **Say:** "Twenty years of built-up growth. The pattern is public; the permits are not."

- **80.4 km² built-up in 2000 → 95.4 km² in 2020**, from GHSL satellite surface, ~100 m pixels.
- *"A warehouse and ten kiosks can add the same pixels. This is the pattern, not the parcels."*
- Ask: *"Pick the fastest-growing fringe cells — what did the county plan there in 2000?"* The
  answer explains most of today's water and road gaps.

## Step 8 — Hand them the controls (3 min) · `8`

> **Say:** "Which decision would YOU change? Open the site, drop a pin, find out."

- Switch to `#/try` (or press `Esc`, click **Try it**). Tap somewhere in the room's own
  neighbourhood if you know it.
- The pin card answers: nearest clinic + walk minutes, flood class, shops/schools within 250 m, cell
  population — and says so when a value cannot be known.
- Invite two people to call out a place. Drop the pin there. *"This is the whole site: no login, no
  install, works on your phone with the wifi off."*

---

## 26:00 — Careful (2 min) · `#/careful`

Walk the list, don't read it:

> "Population is modelled. Flood is a global river model. Growth is surface, not buildings. Walk
> times assume the path is passable. Shops are crowd-mapped and biased to formal, central places.
> **A 'modelled' number in a landlord's pitch deck is still a model — ask for the confidence note
> every time.**"

Then the ethics line that earns the room's trust: *"Maps decide budgets. Presenting an unknown as
certain is how the poorest neighbourhoods get under-counted twice."*

## 28:00 — How Rotary starts (2 min) · `#/start`

Five moves, all cheap:

1. **Map a gap, don't model it** — adopt one lens for your neighbourhood; the pipeline reruns for
   any county.
2. **Fill the map** — a Saturday mapathon adds the missing shops, schools and clinics.
3. **Pair every map with ground truth** — one hour of pavement counting beats any kernel density.
4. **Ask the county for the closed data** — drainage plans, school placement records, clinic
   registers. An FOI letter turns the weakest lens into the strongest.
5. **Teach the confidence note** — the habit worth spreading is asking "how confident are we?"

## 30:00 — Close

Put the QR on screen (it's already at the bottom of `#/start`):

> "Scan that. It works on any phone, nothing to install, and it will still work when the venue wifi
> gives up. Go and find one decision in your own neighbourhood where the map and the ground
> disagree — that's your project."

---

## Questions you will get

| Question | Answer |
|---|---|
| "How accurate is it?" | Per lens, printed on screen. Retail/transport/health/schools/growth = **medium**; floods and agriculture = **low**. The confidence note says exactly where it goes dark. |
| "Where does the data come from?" | OpenStreetMap (ODbL), WorldPop 2020 (CC-BY), JRC GLOFAS + GHSL (CC-BY), FEWS NET county NDVI (CC-BY), OCHA COD-AB boundaries (CC-BY). All listed with licences and retrieval dates on `#/methods`. |
| "Can I use it for my ward?" | Yes — it's static files; the pipeline in `src/` reruns for any county. Bring the boundary and the extract. |
| "Does it track me?" | No. No accounts, no analytics, no network requests at runtime. Pins are never stored or sent; notes stay in your browser. |
| "Why is my area blank?" | Blank means **not mapped**, not empty. That's the Agriculture lesson, and the reason move #2 is a mapathon. |
| "Is this AI?" | It's geospatial analysis — spatial joins, kernel density, Dijkstra, raster aggregation — plus the honest framing that most "AI map" claims skip. No model is guessing here; every number is traceable to a file. |

## If the tech fails

Everything is local. If the browser dies, the talk survives on this sheet alone — the six numbers to
say out loud are: **2,332 shops · 447 transit stops · 1,012 clinics · 248 flood cells holding 8,444
people · 159 farmland-only cells · 80.4 → 95.4 km² of built-up land in twenty years.**
