# Don't Wake the Chief

**A four minute night heist where every guard is a live AI, and code, not the model, decides if you are lying.**

**Play it:** https://chief-eight-omega.vercel.app (laptop or phone held sideways, no sign up)

![Floor 3: the Chief asleep at his desk, the vault next door, and a guard letting the cleaner through](docs/hero.png)

Fireworks Ultra-fast Buildathon. Indie track, Open + closed category.

---

## Three things you can check in five minutes

1. **Code decides what is true, the model only talks.** Every line you type is parsed into claims, and the engine checks each claim against tonight's roster, shifts and radio. The model never decides if you lied, who trusts you, or whether you win. Proof: `src/engine/claims.ts`, `src/engine/game.ts`, and 219 tests (`npm test`).
2. **Live guard replies come back in under a second.** Guards speak through Fireworks on `deepseek-v4p1-flash-1214-ultrafast`. Measured live on Dec 20: 0.4 to 0.9 s a line, $0.0001 to $0.0009 a line.
3. **Your lie spreads and changes on the radio.** Tell one guard who sent you. He reports it on air, the next guard repeats it in his own words, and the story drifts hop by hop. Open the "Your story" tab in game to watch the chain.

## How a night works

1. **Pick a cover:** night cleaner, new hire or elevator tech.
2. **Talk to a guard.** Say who sent you, who cleared you, or which company you are with, using a name nobody in the building would know. A name the building can check (a guard on vacation, the wrong floor) gets you caught.
3. **Your story goes out on the radio.** Guards who hear it let you pass.
4. **Catch the vault code** when it airs on the radio.
5. **Get past the guard on the vault door.** He asks who sent you. Tell him your story.
6. **Open the vault, and the alarm goes up.** Every guard stops you again on the way out and asks twice. Tell the same story you told before. Name someone else and the whole floor hears it.
7. **Walk out through the lobby** before 4:00 runs out.

**The Chief** wakes when you change your story after the alarm, or when the building gets too suspicious (lies the building can check, ignoring a guard, wrong codes on the keypad). He reads the radio, finds where your stories disagree, and questions you. He only believes things the building can check, like your real cover name or who booked you. Two wrong answers and the building locks down. Wake him a third time and he locks it down without asking.

Controls: arrows or A/D to walk, W/S on the stairs, E to talk or use the keypad. On a phone, the on screen pad does the same.

## How Fireworks is used

| Job | Model | Why |
|---|---|---|
| Turn your line into claims | Nexus Auto (`model: "auto"`) | The router picks the model for each parse |
| Guard lines | `deepseek-v4p1-flash-1214-ultrafast`, reasoning off | Thirty guards need replies fast and cheap |
| Sharp guards (your story got clever) | the same model, reasoning on | A harder question when you push your luck |
| The Chief | `glm-5p3-fast`, reasoning on | A bigger model for the cross check |

The key lives only on the server (`api/_llm.ts`). Every call is capped per session and per network address.

Every guard and Chief line shows, in faint type, the model that served it and how long the reply took. Radio lines that carry your words show the model that read them; lines the game passes on by itself are marked `code`. A whole night costs about a tenth of a cent in my runs. Add `?debug` to the URL to see the running cost against Claude Opus 5.5.

## What is real and what is not

| Part | Status |
|---|---|
| Guard and Chief lines | Live model calls. If a reply comes back empty or breaks character twice, a short line written for that verdict is used instead. |
| Lie detection | Code, against facts generated for tonight |
| The building | Generated from the date, so everyone plays the same tower each day |
| Lie test (`npm run lies`) | 50 lines plus 15 controls, 0 misses. It feeds claims straight to the checker, so it tests the rules |
| Parser test (`npm run parse`) | 25 real lines through the live parser: 25 of 25 parsed as the game needs. Results in `docs/parse-test.md` |
| Nexus Auto | Live. On my account it served the fast DeepSeek model for every parse; I never saw it pick a closed model |

## Limits

- The parser is a model, so a strange line can still be misread. A name you say sent or cleared you is never taken as your own name; code removes that case.
- Phones need to be held sideways. Very small screens get tight.

## Run it yourself

```bash
npm install
npm test          # 219 tests
npm run lies      # the lie test
echo FIREWORKS_API_KEY=your_key > .env.local
npx vercel dev    # game plus the model API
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
