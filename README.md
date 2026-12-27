# Table Runners

A 3D betting game for 2 to 6 players in the browser. Four household objects run down the dining table;
you bet on them, sneak a card into the deck, and hope yours doesn't go over the edge. An original game
with its own rules, characters and art.

    npm install
    npm start        # http://localhost:3000
    npm test

Start a table and share the link, QR code or five letters. Bots can fill empty seats. To play several
seats on one computer, use private windows. The rules are behind the `?` button.

If somebody disappears for 30 seconds, a bot plays for them until they are back.

## How it works

- `game.js`: the rules. Only `viewFor()` output is ever sent to a player, so cards stay secret.
- `bot.js`: bots, which decide from the same view a player gets.
- `server.js`: Express + Socket.IO. Tables, hosting, reconnecting, race timing.
- `public/models.js` builds every 3D model in code, `scene.js` acts out what the server says happened,
  `app.js` is the interface, `sound.js` makes the sounds.
- `node scripts/balance.mjs` simulates games. Run it after changing cards or payouts.

Games live in memory, so a server restart ends them. Run a single instance.

## Deploy

Any host that runs a long-lived Node process works, such as Render: build `npm install`, start `npm start`.
