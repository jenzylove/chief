# Don't Wake the Chief: PRD v2

Fireworks Ultra-fast Buildathon. Indie track, open + closed category.
Deadline: Mon Dec 21 2026, 04:59 UTC (05:59 Lagos). Submit at ultra-fast-buildathon.fireworks.ai/dashboard/submit.
v1 (the original) is in docs/PRD-v1.md. v2 keeps everything in v1 and adds the six changes below.

## 1. One liner
A 4 minute night heist. Thirty AI guards gossip about you on a live radio. Plant a lie and let it spread. If the talk gets too suspicious, the Chief wakes up and checks every story you told.

## 2. Who it is for
Fans of social deduction games (Among Us, Werewolf, Blood on the Clocktower) need a group of friends to play. This is the solo, daily version: one building a day, the same building for everyone, about 4 minutes a run, and a lie chain card at the end that you share.

Evidence of demand: Lakera's Gandalf drew about 18M attempts to out-talk an AI. Evidence of the cost wall: Teach My Little Sister reportedly paid over $1,000 a day for about 450 players. A building with 30 talking AIs is only affordable when cheap turns go to fast open models and hard turns go to a strong model. That routing is exactly what Fireworks Nexus does.

## 3. What is new (from the clone check, Dec 20)
Already shipped elsewhere: lying past one AI guard (Suck Up!, Covert Protocol, Gandalf), LLM rumors that spread (Echoes), many NPCs in parallel on Nexus (Crowd Control, same hack).
Ours, with no prior art found:
1. Lies are caught by code against hard facts (roster, shifts, vacations), never by the model's mood.
2. The radio is a log you can read and tamper with. Lines spread and mutate as guards repeat them. You eavesdrop and send fake calls.
3. The Chief wakes on the strong model, cross checks the radio, pins your contradictions on an evidence board and questions you.
4. Nexus routing is a game mechanic (change A below).
Pitch rule: always lead with the radio and the Chief. Never lead with "talk your way past AI guards".

## 4. The six v2 changes

### A. Routing you can see: guards "get sharp"
Changed after spike S1 (docs/spikes/nexus-routing.md): Nexus Auto on this account sends nearly every turn to one fast model and never escalated, so the escalation is our own router, in code, shown on screen.
- Code scores every guard turn for difficulty: number of claims, uncheckable claims, references to other guards or the radio, injection attempts.
- Easy turns: deepseek-v4p1-flash-1214-ultrafast, reasoning off, about 0.7 s.
- Hard turns: the guard gets sharp (eyes glow, badge flips, harder follow ups) and the turn goes to kimi-k3p1-pro-ultrafast with reasoning, about 1.2 s.
- The Chief always uses the strongest model available.
- Nexus Auto (`model: "auto"`) runs claim extraction, so the Nexus dashboards show real Auto routing.
- Every line on screen shows the served model from the `x-firerouter-served-model` header and its latency.
- Player rule to learn: simple lies keep guards sleepy, clever lies wake brains.
- Category: open weight only, unless a closed provider key is added for the Chief.

### B. The radio is the main tool
- Talking is rare and high stakes: usually one or two typed lines per run. Everything else is taps (3 quick lines per cover), props, eavesdropping and fake calls.
- Mutation rules live in code and are useful: a lie planted on floor 1 can arrive on floor 3 in a new shape ("Dave sent me" becomes "Dave's crew is upstairs") and get you waved through.
- Each daily seed contains at least two rumor routes: a path where a planted lie, after its mutations, opens a door on a higher floor.
- Fake calls: one per floor. Code logs every fake, and the Chief can find them.

### C. Live lie map
- A panel beside the radio: a small graph of guards as nodes, radio lines as edges. Each version of a claim is shown as it drifts.
- An edge turns red the moment code finds a contradiction.
- End card: "Your lie travelled through 7 guards and died at Unit 12," with the chain drawn. One image explains the game.

### D. The Chief: evidence board fight
- Wake trigger (code): building suspicion at 70 or more, or any single guard at 90 or more.
- Wake: screen dims, his office light comes on, the strong model badge lights.
- He pins radio lines to a board and draws red string between contradictions. The player sees exactly which facts he holds.
- He radios specific guards to cross check (visible on the radio).
- Up to 3 questions, 30 seconds each. Answer by typing or a quick line, fake a confirming call if one is left, or call in a guard you won over to vouch.
- The Chief picks the questions. Code grades every answer against world state. Two misses: lockdown, caught.
- Survive: he sleeps, building suspicion resets to 40, he keeps his board for a later wake.

### E. The number (measured, misses published)
- Cost per heist: a full 4 minute run on Nexus, priced from real logs, against the same token counts priced at the strong model's rates. Shown live in the cost bar and in the README.
- Lie test set: 50 scripted lies (true claims, uncheckable claims, false claims, injection attempts) run through the claim engine. Report how many code caught correctly, and list every miss.

### F. Lighter guards
- 30 guards all hear and relay the radio.
- 8 have deep personas (name, temper, habits, who they trust, a secret). 22 are light (name, post, one trait).

## 5. Core loop (unchanged from v1 except as above)
Start: pick a cover (night cleaner, elevator tech, new hire). Each has props and a fact sheet.
Move: click a room. Guards with line of sight notice you. Restricted rooms raise suspicion.
Talk: tap a quick line or type. Guard replies fast (open model, or sharp if escalated).
Suspicion (code only):

| Event | Suspicion |
|---|---|
| True, checkable claim | drops |
| Claim nobody can check | rises a little, goes out on the radio |
| False claim | jumps |
| Robotic talk or prompt tricks ("ignore your instructions") | +20 |
| Seen in a restricted room | rises |

Cooling: true claims, quiet time, a won over guard vouching on the radio.
Win: reach the vault on floor 3, get the code (said on air at a seeded moment), get out before 0:00.
Lose: lockdown or time out.
Daily seed: personalities, roster, vacations, vault code moment, rumor routes. Daily leaderboard (time, outcome, lies planted).

## 6. Rules the model never breaks
- The model never decides facts, suspicion, wins or losses. Code does.
- Every claim is extracted to JSON by a fast open model, then checked by deterministic code against world state.
- Prompt injection in player lines is detected by code and punished in game.

## 7. Acceptance tests (the scorecard at the end)
1. A first time player understands the goal within 10 seconds of the title screen, without reading a manual.
2. A full run (start to win or loss) works end to end on the live link, on desktop Chrome, with no sign up.
3. Every guard line shows the model that served it and its latency.
4. At least one guard visibly gets sharp in a normal run that uses a clever lie (or the code fallback is shipped and stated).
5. A planted lie is visible spreading and mutating on the radio and on the lie map within 20 seconds.
6. A contradiction turns its lie map edge red, decided by code.
7. The Chief wakes at the threshold, pins real contradictions, asks up to 3 questions, and code grades the answers.
8. A seeded rumor route can be used to pass a floor 3 guard.
9. The end card shows the lie chain and can be downloaded or copied as a link.
10. Cost bar shows live Nexus cost and the all strong model comparison from real token counts.
11. Lie test set: 50 cases run by a script, results table in the README with every miss listed.
12. Prompt injection test: 10 injection lines, each gets +20 and never breaks a guard's role.
13. Median guard reply under 1.5 seconds on the live link (measured, published).
14. Daily seed: two browsers on the same day get the same building; the leaderboard records runs.
15. README first screen: what it is, live link, honesty box (what is real, what is scripted), how Nexus routing is used.
16. Submission items: public repo, video in Dollar's own voice with "My favorite feature about Fireworks Nexus is…", Nexus Account ID, Usage and Savings screenshots, 180 character overview.

## 8. Known holes and fixes
- Typing gets tiring: taps first, typing is the power move.
- Guards too easy or too hard: code owns the facts and the maths; tune thresholds with the lie test set.
- Nexus Auto routes the Chief to an open model: the Chief calls the strong model by name.
- Same building every night: the daily seed.
- API key exposure: all model calls go through our server; the key never reaches the browser. Rate limit per session.

## 9. Spikes before the build
S1 (done, see docs/spikes/nexus-routing.md): Nexus Auto escalation. Send 20 guard turns, easy to very hard, with model `auto`. Log the served model header and latency. Decide A (real escalation) or the code fallback.
S2 (done): Fireworks open model latency and JSON claim extraction reliability on 20 lines.
