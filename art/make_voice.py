"""Records the announcer. Run: uv run --python 3.12 --with kokoro-onnx --with soundfile art/make_voice.py <folder with kokoro.onnx and voices.bin> <output folder> [voice]
Kokoro is an open model (Apache 2.0) that runs on this computer: https://github.com/thewh1teagle/kokoro-onnx"""
import json, os, sys
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
src, out = sys.argv[1:3]; voice = sys.argv[3] if len(sys.argv) > 3 else 'bm_george'; only = sys.argv[4].split(',') if len(sys.argv) > 4 else None
NAMES = ['Dame Dribble', 'Prickly Keith', 'Popsworth', 'Admiral Squeak', 'Gumdrop Gus', 'Curdle Carl', 'Count Aubergine', 'Tick-Tock Tess', 'Ginger Bert', 'Enzo Espresso', 'Ava Cado', 'Gourdon']
INTRO = ["Full of tea, and full of opinions! It's Dame Dribble!", "Do not hug him! It's Prickly Keith!", "Two slots, no brakes! It's Popsworth!", "Commander of a very small bath! Admiral Squeak!",
         "Two pence a go, no refunds! Gumdrop Gus!", "Best before last Tuesday! It's Curdle Carl!", "Purple, posh, and slightly bruised! Count Aubergine!", "Never late, always loud! Tick-Tock Tess!",
         "Run, run, as fast as you can! It's Ginger Bert!", "He has not slept since March! Enzo Espresso!", "Ripe for about eleven minutes! It's Ava Cado!", "Big, round, and hollow inside! It's Gourdon!"]
FALL = [["Dame Dribble is off the table! That's the end of the good china!", "Oh no! Dame Dribble meets the floor!"],
        ["Prickly Keith is off the table! Mind your feet!", "Over the edge goes Prickly Keith!"],
        ["Popsworth is off the table! He's toast!", "Popsworth hits the floor! Crumbs everywhere!"],
        ["Admiral Squeak is overboard!", "Admiral Squeak is off the table! Man down!"],
        ["Gumdrop Gus is off the table! Sweets for everyone!", "Down goes Gumdrop Gus! That's one way to get your money back!"],
        ["Curdle Carl is off the table! No use crying over it!", "Curdle Carl hits the floor! Fetch a mop!"],
        ["Count Aubergine is off the table! That will bruise!", "Count Aubergine is down for the count!"],
        ["Tick-Tock Tess is off the table! Time's up!", "Oh dear! Tick-Tock Tess has stopped!"],
        ["Ginger Bert is off the table! That's the way the cookie crumbles!", "Snap! There goes Ginger Bert!"],
        ["Enzo Espresso is off the table! What a grind!", "Enzo Espresso hits the floor! Decaf from now on!"],
        ["Ava Cado is off the table! Guacamole!", "Ava Cado goes over the edge! That's the pits!"],
        ["Gourdon is off the table! Smashing pumpkin!", "Over goes Gourdon! Soup, anyone?"]]
L = {}
for r, n in enumerate(NAMES):
    L[f'intro{r}'] = INTRO[r]
    for k, t in enumerate(FALL[r]): L[f'fall{r}{"ab"[k]}'] = t
    L |= {f'finish{r}1': f'{n} wins the race!', f'finish{r}2': f'{n} comes home second!', f'finish{r}3': f'{n} takes third!',
          f'topple{r}': f'{n} falls flat!', f'rise{r}': f'{n} is back up!', f'back{r}': f'{n} is running the wrong way!', f'front{r}': f'{n} turns around again!',
          f'nap{r}': f'{n} has nodded off!', f'wave{r}': f'{n} stops to wave at the crowd!',
          f'slip{r}': f'{n} slips in the gravy!', f'cork{r}': f'{n} has lift-off!', f'sneeze{r}': f'Bless you, {n}!',
          f'honey{r}': f'{n} is stuck in honey!', f'cat{r}': f'Look out, {n}! The cat!', f'lead{r}': f'{n} takes the lead!', f'swap{r}': f'{n} swaps places!'}
L |= dict(bell="Dinner bell! Everybody shuffles!", rush="Sugar rush! Every dash goes further!", lazy="Round and round they go!", yank="There goes the tablecloth!",
          thump="Somebody has thumped the table!", gravy="Gravy on the table! Watch your step!", baguette="Mind the baguette!", encore="Encore! Same again!", trade="First and last trade places!", wrap="Safe and snug in bubble wrap!", popped="Pop! Saved by the bubble wrap!", horn="Good grief, what a racket!", fizzle="Too late! Nothing happens.",
          race1="Good evening, and welcome to a civilised supper.", race2="Race two! A storm is rolling in!", race3="The final race! Midnight disco! And everything pays double!",
          three='Three!', two='Two!', one='One!', go='And they are off!', last5='Only five cards left!', served='Dinner is served! The race is over!', nobody="Nobody left standing! The race is over!",
          sneak='Sneak a card into the deck. Nobody will know.', bet='Place your bets!', yourturn='Your turn to bet!', champion='What a night! We have a winner!', meddle='Meddling time! Who wants to cause trouble?', meddled='Meddling is over! Back to the race!')
os.makedirs(out, exist_ok=True); k = Kokoro(os.path.join(src, 'kokoro.onnx'), os.path.join(src, 'voices.bin')); total = 0
for key, text in L.items():
    if only and key not in only: continue
    a, sr = k.create(text, voice=voice, speed=1.12, lang='en-gb')
    loud = np.where(np.abs(a) > .01)[0]; a = a[max(loud[0] - 400, 0):loud[-1] + 1800]
    a = np.tanh(a / np.sqrt(np.mean(a ** 2)) * .16 * 1.25) * .9  # even, punchy loudness
    a[-600:] *= np.linspace(1, 0, 600); total += len(a) / sr
    sf.write(os.path.join(out, key + '.mp3'), a, sr, format='MP3', subtype='MPEG_LAYER_III')
print(len(L), 'lines,', round(total), 'seconds,', sum(os.path.getsize(os.path.join(out, f)) for f in os.listdir(out)) // 1024, 'KB')
if not only: json.dump(L, open(os.path.join(src, 'lines.json'), 'w'))
