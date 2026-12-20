# Don't Wake the Chief — PRD

Fireworks Ultra-fast Buildathon · Indie track · open + closed models
Deadline: Sunday Dec 20, 8:59 PM PST (Monday Dec 21, 5:59 AM Lagos), per the official rules page.

## 1. One-liner
A 4-minute night heist. 30 AI guards gossip about you over a live radio, and you can listen in and fake calls. If the talk gets too suspicious, the Chief wakes up and checks every story you told.

## 2. Why it's fun and new
- You have more ways to play than chat: pick a cover, move room to room, use props, eavesdrop on the radio and fake calls.
- Your lies spread and change as guards repeat them, so you have to keep your story straight.
- The Chief is a boss fight you can survive, not a coin flip.
- Closest existing game: Prompt Heist (dev.to). It has one guard per gate, no map, no radio and no cross-checking. In this buildathon, Crowd Control has 20 villagers reacting to one speech, which is a different game.

## 3. Evidence
- Interest: Lakera's Gandalf drew about 18M prompts, and *Suck Up!* sold to paying players.
- Cost problem: *Teach My Little Sister* reportedly paid over $1,000 a day for about 450 players. Routing the many cheap turns to fast open models is what makes a 30-NPC game affordable.

## 4. Why Fireworks / Nexus is load-bearing
- 30 guards: fast open models via Nexus (sub-second replies, cheap, many parallel calls).
- The Chief: a closed frontier model (Claude), called rarely, only when he wakes.
- On screen: every radio line shows which model spoke and its latency. A live cost bar shows the open-model calls against the Chief's few Claude calls, next to what the same run would cost on Claude alone.
- Rules note: verified Nexus use means the coding agent is connected to Nexus during the build. Token count, spend and savings earn no points on their own, so the cost bar is there to explain the design, not to claim points.

## 5. Front door
A web link with no sign-up. You see the building at night, three cover cards and a 4:00 timer.

## 6. Core loop
### Start (about 5 s)
- Pick a cover: elevator tech, night cleaner or new hire. Each gives props and a fact sheet (name, who sent you, shift, badge level).
- The building has 3 floors, 30 guards and a vault on the top floor.

### Move
- Click a room. Guards with line of sight notice you, and one walks up to talk.
- Being seen in a restricted room raises suspicion.

### Talk
- Type a line, or tap one of 3 quick lines from your cover.
- The guard replies in under a second (open model).

### Suspicion (decided by code, never by the model)
Each player line is parsed into claims, which are checked against the building's world state (roster, shifts, badge rules, who is on vacation).
| Event | Suspicion |
|---|---|
| True, checkable claim | drops |
| Claim nobody can check | rises a little, and goes out on the radio |
| False claim | jumps |
| Odd or robotic talk, or prompt tricks ("ignore your instructions") | +20 |
| Seen in a restricted room | rises |
Each guard has a personal value from 0 to 100, and the building has a total.

### Radio
- Every conversation becomes a readable radio line, e.g. "Unit 7: elevator guy on 2 says Dave sent him."
- Guards repeat lines and change details as they spread (telephone game, with mutation rules in code).
- At some point a guard says the vault code on air, so listening pays.

### Fake a call
- Once per floor, the player can send a fake radio call, e.g. "Unit 3: all clear on 2."
- Code logs it as a fake, so the Chief can catch it later.

### Cooling down
Suspicion falls when your claims check out, when time passes quietly, and when a guard you won over vouches for you on the radio.

### The Chief wakes
- Trigger: building total ≥ 70, or any one guard ≥ 90.
- The screen dims and the Claude badge lights up.
- He reads the full radio log, your claims and the fake-call log, and you watch him radio specific guards to cross-check.
- He asks you up to 3 questions, with 30 seconds each. You can answer, fake a confirming call (if you have one left), or get a won-over guard to vouch.
- Two misses means lockdown and you're caught.
- If you survive, he goes back to sleep, building suspicion resets to 40, and he keeps notes for any later wake.

### End
- Win: reach the vault, get the code and get out before 0:00.
- Lose: lockdown or the timer runs out.
- End card: "Caught by the Chief on: 'Dave sent me.' Dave is on vacation." It shows the radio chain that carried the lie, and it's ready to share.
- Daily building: everyone plays the same seed each day (guard personalities, rosters, where the vault code comes up), with a daily leaderboard.

## 7. Known holes and fixes
- Typing gets tiring: quick lines and props keep it to one or two lines per guard.
- Guards too easy or too hard: code owns the facts and the suspicion math, and the model only voices the guards.
- Prompt injection against guards: it's detected and punished in game (+20).
- Nexus Auto might send a Chief turn to an open model: the screen shows which model answered. Fallback: call Claude by name for the Chief. This needs testing on day one.
- Every night the same: the daily seed changes personalities, rosters and where the vault code comes up.

## 8. Architecture
- Frontend (teammate): building map (3 floors, rooms, guard sprites), radio feed, suspicion meters, Chief overlay, timer, end card, daily leaderboard.
- Backend (Dollar):
  - World state per daily seed: roster, shifts, badge rules, vacation list, vault code holder.
  - Claim extractor: a fast open model returns JSON claims from the player's line, then deterministic checks run against the world state.
  - Suspicion engine (pure code).
  - Guard voice: open model via Nexus, given persona + known facts + current suspicion, and returns one line.
  - Radio engine: queues lines, guards re-broadcast with mutations, and the vault code drop is scheduled.
  - Chief: Claude via Nexus (or named), given the radio log + claims + fake-call log, and returns cross-check radio calls + up to 3 questions + a grade for each answer.
  - Telemetry per call: model, latency, tokens, cost, shown on screen.
- Leaderboard: daily seed, stores the time and outcome.

## 9. Demo plan (under 4 minutes)
1. Open the link, pick "night cleaner".
2. Talk past two guards with quick lines. Show the model badge and the latency on each line.
3. Tell one lie ("Dave sent me") and watch it spread and mutate on the radio.
4. Eavesdrop and catch the vault code.
5. Push suspicion over 70. The Chief wakes on Claude, cross-checks, and asks 3 questions.
6. Survive by faking a confirming call. Reach the vault and win, or get caught and show the end card.
7. Close on the cost bar: the open-model calls against the Chief's Claude calls, compared with an all-Claude run.

## 10. Submission checklist
- Public repo with clean, incremental commits (no dump commits). Commits authored by jenzylove, with no AI co-author lines.
- Live link.
- Demo video in Dollar's own voice (no AI voiceover). The rules ask the video to include the line "My favorite feature about Fireworks Nexus is…".
- A screenshot of the Nexus usage dashboard, with private details redacted.
- A note saying which parts were AI-generated.
- Proof of a Nexus-connected coding agent during the build.
- README: what it is, how Nexus routing works, how to run it.
- Re-check the official rules page for anything else required before submitting.
