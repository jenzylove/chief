# Don't Wake the Chief

**Play the intruder for four minutes, then see the one door rule that would have stopped you.**

**Play it:** https://chief-eight-omega.vercel.app (laptop or phone held sideways, no sign up)

![Floor 3: the Chief asleep at his desk, the vault next door, and a guard letting the cleaner through](docs/hero.png)

Fireworks Ultra-fast Buildathon. Indie track, Open + closed category.

---

## Who it is for, and why

Most break ins do not beat a lock. They beat a person: someone says a name the guard or the help desk cannot check, sounds routine, and gets waved through. In 2023 a caller posing as an employee talked a casino group's IT help desk into a reset, and the company was down for days. Pretexting like this was about 30% of social engineering incidents in Verizon's 2025 Data Breach Investigations Report, as summarized by DomainTools.

Security training mostly runs the attack on staff and grades them. This game turns it around. **Front desk staff, guards and help desk teams play the intruder** against 30 live AI guards, and learn the move by doing it. When the night ends, the game names what they did and **runs their own night again under a door rule**, line by line, to show exactly where a callback would have stopped them.

It is also just a heist game. Anyone can play a night for free.

Sources: [MGM help desk breach (Specops)](https://specopssoft.com/blog/mgm-resorts-service-desk-hack/), [DBIR 2025 summary (DomainTools)](https://www.domaintools.com/blog/reflections-2025-verizon-dbir), [help desk attacks, Nov 2026 (Barracuda)](https://blog.barracuda.com/2026/11/24/help-desk-social-engineering-attacks).

## The number

`npm run rules` plays 149 scripted break ins through the game engine on 30 generated buildings, with five cover stories, under three door rules. Pure code, no model, the same result every run. Full table: [`docs/rule-test.md`](docs/rule-test.md).

| Door rule | Break ins that got out |
|---|---|
| Take their word (how the night plays) | 149 of 149 |
| Call back first: check the staff list, call the person, the desk or the company named | 30 of 149 |
| Call back, and no answer means no | 0 of 149 |

**All 30 that beat the callback named a real manager who works days:** the phone rings out at night, and the guard takes their word. Only "no answer means no" closes that gap. Help desk attacks pick real names for the same reason.

## Three things you can check in five minutes

1. **Code decides what is true, the model only talks.** Every line you type is parsed into claims, and the engine checks each claim against tonight's roster, shifts and radio. The model never decides if you lied, who trusts you, or whether you win. Proof: `src/engine/claims.ts`, `src/engine/game.ts`, and 229 tests (`npm test`).
2. **The replay is your own night, not a script.** Every line you said is run again from the exact moment you said it, with guards following the rule (`replayNight` in `src/engine/game.ts`, rules in `src/engine/policy.ts`).
3. **Live guard replies come back in under a second.** Guards speak through Fireworks on `deepseek-v4p1-flash-1214-ultrafast`: 0.3 to 0.9 s a line in live runs. The conversation only works as a game because the reply lands before the player stops waiting.

## How a night works

1. **Pick a cover:** night cleaner, new hire or elevator tech.
2. **Talk to a guard.** Say who sent you, who cleared you, or which company you are with, using a name nobody in the building would know. A name the building can check (a guard on vacation, the wrong floor) gets you caught.
3. **Your story goes out on the radio.** Guards who hear it let you pass.
4. **Catch the vault code.** It is read out on the radio on the third floor. Be up there when it airs; miss it and it goes out again 40 s later.
5. **Get past the guard on the vault door.** He asks who sent you. Tell him your story.
6. **Open the vault, and the alarm goes up.** Every guard stops you again on the way out and asks twice. Each answer has to name your story again; small talk does not count. Name someone else and the whole floor hears it.
7. **Walk out through the lobby** before 4:00 runs out.
8. **The debrief.** How you got in, named the way security teams name it (borrowed authority, borrowed vouch, vendor pretext, spoofed voice), then your night under each door rule.

**The Chief** wakes when you change your story after the alarm, or when the building gets too suspicious (lies the building can check, ignoring a guard, wrong codes on the keypad). He reads the radio, finds where your stories disagree, and questions you. Your answer has to be about what he asked, and back it with something the building can check, like your real cover name or who booked you. Reciting your cover card is not an answer. Two wrong answers and the building locks down. Wake him a third time and he locks it down without asking.

Controls: arrows or A/D to walk, W/S on the stairs, E to talk or use the keypad. On a phone, the on screen pad does the same.

## How Fireworks is used

| Job | Model | Why |
|---|---|---|
| Turn your line into claims | Nexus Auto (`model: "auto"`) | Routed by Nexus. On my account it served the fast DeepSeek model every time |
| Guard lines | `deepseek-v4p1-flash-1214-ultrafast`, reasoning off | Thirty guards need replies fast and cheap |
| Sharp guards (your story got clever) | the same model, reasoning on | A harder question when you push your luck |
| The Chief | `glm-5p3-fast`, reasoning on | Stays in character for a three question interrogation. Code grades the answers |

The key lives only on the server (`api/_llm.ts`). Calls are capped per session and per network address, counted on each server instance.

Every guard and Chief line shows, in faint type, the model that served it and how long the reply took. Radio lines that carry your words show the model that read them; lines the game writes itself, and the rare written line used when a model reply breaks character twice, are marked `code`. One measured winning night cost $0.0078 over 32 calls, under a cent. Add `?debug` to the URL to see the running cost.

## What is real and what is not

| Part | Status |
|---|---|
| Guard and Chief lines | Live model calls. If a reply breaks character twice, a short written line for that verdict is used and marked `code` |
| Door rule test (`npm run rules`) | 149 scripted break ins per rule through the real engine. The intruder is a script, so it shows what each rule stops, not how people play |
| The replay | Code reruns your own lines from the exact state they were said in |
| Lie detection | Code, against facts generated for tonight |
| The building | Generated from the date, so everyone plays the same tower each day |
| Lie test (`npm run lies`) | 50 claims, 0 misses, plus 10 prompt injection lines and 5 clean controls. It feeds claims straight to the checker, so it tests the rules |
| Parser test (`npm run parse`) | 25 real lines through the live parser with the building's names: 25 of 25 parsed as the game needs. 4 of the lines are word for word in the parser prompt's examples and are marked. Results in `docs/parse-test.md` |
| Nexus Auto | Live. On my account it served the fast DeepSeek model for every parse; I never saw it pick a closed model |

## Limits

- The parser is a model, so a strange line can still be misread. A name you say sent or cleared you is never taken as your own name; code removes that case.
- Phones need to be held sideways. Very small screens get tight.
- The door rule test uses one scripted intruder and one story per night. It shows what each rule stops; it is not a study of how people behave. The cost of the strict rule (real visitors turned away when their contact is off shift) is not measured.
- The callback model is simple: night staff, the desk and the bookings sheet answer; day staff do not.

## Run it yourself

```bash
npm install
npm test          # 229 tests
npm run lies      # the lie test
npm run rules     # the door rule test, writes docs/rule-test.md
cp .env.example .env.local   # then paste your Fireworks key
npm run dev       # game plus the model API on http://localhost:5173
npm run parse     # the live parser test (uses the key)
```

## Team

Built by Dollar ([jenzylove](https://github.com/jenzylove)).

## Built during the event

Everything here was written during the buildathon, on Dec 20 2026 (first commit 00:18 UTC). The commit history shows each step, and `docs/BUILD_LOG.md` tells the story.

**AI use:** I used AI for coding assistance (Claude Code, and OpenCode through Fireworks Nexus). The game idea, the design and how it plays are mine.

## Credits

- Fonts: Anton, Barlow Semi Condensed and Share Tech Mono, via Fontsource (SIL Open Font License).
- Art, characters and sound are drawn and synthesized in code for this game.

## License

MIT, see `LICENSE`.
