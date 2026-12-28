# Table Runners

A 3D betting game for 2 to 6 players in the browser. Four household objects, out of a cast of twelve, run down the dining table;
you sneak a card into the deck, bet on them, and hope yours doesn't go over the edge. An original game
with its own rules, characters and art.

**[Play it here](https://table-runners.onrender.com)**. It sleeps when nobody is playing, so the first visit can take a minute.

![Placing a bet, a duck knocked off the table, an avocado in the gravy, and the winners' podium](docs/screenshots.jpg)

Built with Three.js, Socket.IO and Express, without a build step. The characters are modelled in Blender by script,
the music is improvised in the browser, and the rules run on the server so nobody can peek at the cards.
Made with [Claude Code](https://claude.com/claude-code).

    npm install
    npm start        # http://localhost:3000
    npm test

Start a table and share the link, QR code or five letters. Bots can fill empty seats. To play several
seats on one computer, use private windows. The rules are behind the `?` button.

If somebody disappears for 90 seconds, a bot plays for them until they are back. Somebody who is there but
takes longer than 3 minutes (`TURN_MS`) gets that one choice made for them.

## TV mode

Optional. On a laptop or TV, choose **Use this screen as the TV** on the first page. That screen takes no seat: it shows a big
QR code, and then the race, the commentary, everybody's bets and coins. Everyone plays on their own phone,
which is quiet and shows only the controls. The TV and the first person to join can both start the game.

- The TV gets `spectatorView()` from `game.js`, so no hand, sneaked card or gadget is ever sent to it.
- Phones never load the 3D. `public/flat.js` tells them the story of the race with the timing of `scene.js`, a moment behind the TV.
- After a refresh the TV carries on (click once for sound), and the race waits for it. If it stays away, the phones offer to show
  the race themselves; if it returns, it takes over again. The ✕ on the TV ends TV mode for good.
- `public/tv.js` and `public/tv.css` are the big screen, `public/stage.js` picks between 3D and no 3D.

## The evening

Three races: a civilised supper, a thunderstorm and a midnight disco. Each has more wild cards and the last
pays double. Each race goes: everyone sneaks in a card, everyone bets twice (the second time in
reverse order), then the cards play out. After each race a replay shows the wildest moments. Everyone gets a gadget per race and one table thump per game, to use at the one
moment when the race stops for meddling. The second time through the deck is a sugar rush.

## How it works

- `game.js`: the rules. Only `viewFor()` output is ever sent to a player, so cards stay secret.
- `bot.js`: bots, which decide from the same view a player gets.
- `server.js`: Express + Socket.IO. Tables, hosting, reconnecting, race timing, the TV.
- `public/shared.js`: track size and how long every animation takes. Server and page both use it, so change
  timings only there.
- `public/scene.js`: the director. Cameras, props, and an `act` for every event the rules can produce.
- `public/cast.js`: springs, faces and scarves. `room.js`: the dining room and its three moods.
  `fx.js`: particles. `music.js`: the band, which improvises. `sound.js`: every sound effect.
- `public/faces/`: everybody's picture, taken by opening `/portraits.html`. Retake them after changing a model.
- `public/voice.js` and `public/voice/`: the announcer. The clips are recorded by `art/make_voice.py` with the
  open Kokoro voice model, so nothing is generated while you play.
- `art/build_models.py`: the cast, modelled in Blender. After changing it:
  `blender --background --factory-startup --python art/build_models.py -- <full path>/public/models/cast.glb <folder for previews>`
- `node scripts/balance.mjs` simulates games. Run it after changing cards or payouts.
- `public/props.js` and `art/build_props.py`: the props of the special cards, made the same way into `public/models/props.glb`.
  Shrink that one with `npx @gltf-transform/cli quantize --quantize-normal 8 <props.glb> <props.glb>`.

Games live in memory, so a server restart ends them. Run a single instance.

## The trophy cabinet

A family can keep a trophy cabinet: wins, biggest bets, worst luck, everybody's favourite racer, and trophies to take from
each other. The host makes one in the lobby. Everybody who starts a game at that table gets it too, and the next table that
one of them starts uses it again. A game counts when all three races are over. Bots never get in, and playing without a cabinet works as always.

- A cabinet has no list and no password, only a 20-letter code in its link that cannot be guessed. Whoever has the link can see it and play for it.
- People are recognised by name; capitals and spaces do not matter. The host can rename or merge entries under "Fix a name".
- *Worst luck* is the longest run of bets that did not bring in a single coin. It carries on from one evening to the next.
- `cabinet.js` counts, `store.js` saves, `cabinet-desk.js` connects them to the tables, and `public/cabinet.js` shows it.

One variable says where cabinets are kept. Without it there are none, and the buttons stay hidden.

    CABINET_DB=postgresql://...        # a free Neon database (https://neon.com); the table is made by itself
    CABINET_DB=file:trophies.json      # for development only: hosts like Render forget files

If the database does not answer, the game goes on; the server tries again for about a minute and a half and says so if it did not work out.

## Deploy

Any host that runs a long-lived Node process works, such as Render: build `npm install`, start `npm start`.

## Bets

- Every slip can be taken safe or risky. Racers never cost you coins; 4th simply pays nothing.
- Side bets are yes or no questions; two of the four are drawn for each race. Only a risky one that turns out wrong costs coins.
- Payouts live at the top of `game.js`. `node scripts/balance.mjs` shows how often each side bet comes true and what each slip pays on average; keep those averages close together.
