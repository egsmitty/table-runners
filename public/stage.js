// Who shows the race: this screen in 3D, or the TV. A phone at a table with a TV never loads the 3D at all.
import { createFlat } from './flat.js';

export const faceOf = (who) => `/faces/${who}.webp`; // the same as in scene.js, which a phone may never load

const code = location.pathname.match(/^\/r\/([^/]+)/)?.[1]?.toUpperCase();
const onTv = code && localStorage.getItem('tv') !== code ? fetch(`/tv/${code}`).then((r) => r.json()).catch(() => false) : Promise.resolve(false);
const director = onTv.then((flat) => (flat ? null : import('/scene.js'))); // on its way while the faces load

export async function createStage(canvas, hooks, cast) {
  const it = await director;
  return it ? it.createScene(canvas, hooks, cast) : createFlat(hooks);
}

// The table got a TV, or lost it: start over as the other kind of page. The seat is kept.
export function swap() {
  if (Date.now() - (Number(sessionStorage.getItem('swapped')) || 0) < 5000) return false; // never round and round
  sessionStorage.setItem('swapped', Date.now());
  location.reload();
  return true;
}
