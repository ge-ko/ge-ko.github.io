/* Backgammon rules and computer player. No DOM access, so it also runs in Node.
 *
 * A position is [a, b]: one 26-slot array per player, each written from that
 * player's own point of view. Slot 25 is the bar, 24..1 are the points in the
 * order the player travels, slot 0 holds checkers borne off. A player's point i
 * is the opponent's point 25 - i.
 */
(function (root) {
  'use strict';

  const BAR = 25, OFF = 0;

  function start() {
    const side = () => {
      const a = new Array(26).fill(0);
      a[24] = 2; a[13] = 5; a[8] = 3; a[6] = 5;
      return a;
    };
    return [side(), side()];
  }

  const clone = s => [s[0].slice(), s[1].slice()];

  function pips(side) {
    let n = 0;
    for (let i = 1; i <= 25; i++) n += i * side[i];
    return n;
  }

  function highest(side) {
    let i = 25;
    while (i > 0 && !side[i]) i--;
    return i;
  }

  /* Can player pl move one checker from `from` using `die`, ignoring the
   * obligation to use as many dice as possible? */
  function canStep(s, pl, from, die) {
    const me = s[pl];
    if (!me[from]) return false;
    if (me[BAR] && from !== BAR) return false;
    const to = from - die;
    if (to >= 1) return s[1 - pl][25 - to] < 2;
    const top = highest(me);
    return top <= 6 && (to === 0 || top === from);
  }

  function step(s, pl, from, die) {
    const n = clone(s), to = Math.max(OFF, from - die);
    n[pl][from]--;
    n[pl][to]++;
    if (to > 0 && n[1 - pl][25 - to] === 1) {
      n[1 - pl][25 - to] = 0;
      n[1 - pl][BAR]++;
    }
    return n;
  }

  const isHit = (s, pl, to) => to > 0 && s[1 - pl][25 - to] === 1;

  function without(dice, die) {
    const d = dice.slice();
    d.splice(d.indexOf(die), 1);
    return d;
  }

  const keyOf = s => s[0].join() + '|' + s[1].join();

  /* The largest number of the given dice that can be played. */
  function maxDice(s, pl, dice, memo) {
    if (!dice.length) return 0;
    memo = memo || new Map();
    const key = dice.join() + '/' + keyOf(s);
    if (memo.has(key)) return memo.get(key);
    let best = 0;
    outer:
    for (const die of new Set(dice)) {
      for (let from = 25; from >= 1; from--) {
        if (!canStep(s, pl, from, die)) continue;
        best = Math.max(best, 1 + maxDice(step(s, pl, from, die), pl, without(dice, die), memo));
        if (best === dice.length) break outer;
      }
    }
    memo.set(key, best);
    return best;
  }

  /* Every single-checker move that is legal right now with the dice left:
   * it must keep the maximum number of dice playable, and if only one of two
   * different dice can be played, it must be the larger one when possible. */
  function legalSteps(s, pl, dice) {
    const memo = new Map(), most = maxDice(s, pl, dice, memo);
    if (!most) return [];
    let out = [];
    for (const die of new Set(dice)) {
      for (let from = 25; from >= 1; from--) {
        if (!canStep(s, pl, from, die)) continue;
        if (1 + maxDice(step(s, pl, from, die), pl, without(dice, die), memo) === most) {
          out.push({ from, die, to: Math.max(OFF, from - die) });
        }
      }
    }
    if (most === 1 && dice.length === 2 && dice[0] !== dice[1]) {
      const big = Math.max(dice[0], dice[1]);
      if (out.some(m => m.die === big)) out = out.filter(m => m.die === big);
    }
    return out;
  }

  /* All destinations for one checker, including moves that use several dice.
   * Returns a Map: destination -> list of steps. A multi-dice destination that
   * can be reached with different results (say, hitting on the way or not) is
   * left out, so the player has to choose the route one die at a time. */
  function targets(s, pl, dice, from) {
    const found = new Map();
    let layer = [{ s, dice, at: from, path: [] }];
    while (layer.length) {
      const next = [], here = new Map();
      for (const n of layer) {
        for (const m of legalSteps(n.s, pl, n.dice)) {
          if (m.from !== n.at) continue;
          const node = {
            s: step(n.s, pl, m.from, m.die), dice: without(n.dice, m.die),
            at: m.to, path: n.path.concat(m)
          };
          if (m.to > 0) next.push(node);
          if (found.has(m.to)) continue;
          const old = here.get(m.to);
          if (!old) here.set(m.to, node);
          else if (keyOf(old.s) !== keyOf(node.s)) old.ambiguous = true;
        }
      }
      for (const [to, node] of here) if (!node.ambiguous) found.set(to, node.path);
      layer = next;
    }
    return found;
  }

  const rollToDice = (a, b) => (a === b ? [a, a, a, a] : [a, b]);

  /* All distinct complete plays for a roll: [{ s, path }]. */
  function plays(s, pl, dice) {
    const seen = new Set(), leaves = new Map();
    let most = 0;
    (function walk(cur, left, path) {
      const key = left.join() + '/' + keyOf(cur);
      if (seen.has(key)) return;
      seen.add(key);
      let moved = false;
      for (const die of new Set(left)) {
        for (let from = 25; from >= 1; from--) {
          if (!canStep(cur, pl, from, die)) continue;
          moved = true;
          walk(step(cur, pl, from, die), without(left, die), path.concat({ from, die, to: Math.max(OFF, from - die) }));
        }
      }
      if (!moved && path.length >= most) {
        most = path.length;
        leaves.set(key, { s: cur, path });
      }
    })(s, dice, []);
    let out = [...leaves.values()].filter(p => p.path.length === most);
    if (!most) return [];
    if (most === 1 && dice.length === 2 && dice[0] !== dice[1]) {
      const big = Math.max(dice[0], dice[1]);
      if (out.some(p => p.path[0].die === big)) out = out.filter(p => p.path[0].die === big);
    }
    return out;
  }

  /* True when a player on the bar faces six closed points. */
  function shutOut(s, pl) {
    if (!s[pl][BAR]) return false;
    for (let i = 1; i <= 6; i++) if (s[1 - pl][i] < 2) return false;
    return true;
  }

  /* ---------- Computer player ---------- */

  // Rolls out of 36 that hit a blot at a given distance on an open board.
  const SHOTS = [0, 11, 12, 14, 15, 15, 17, 6, 6, 5, 3, 2, 3, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 0, 1];
  // Worth of owning each point.
  const POINT = [0, 2, 4, 7, 11, 13, 10, 9, 4, 2, 2, 1, 1, 2, 1, 2, 3, 4, 7, 6, 10, 10, 4, 3, 2];
  const PRIME = [0, 0, 0, 3, 9, 18, 32];

  function sideValue(me, opp, exposed) {
    let v = -pips(me), oppHome = 0, home = 0, run = 0, bestRun = 0, runEnd = 0;
    for (let i = 1; i <= 6; i++) {
      if (opp[i] >= 2) oppHome++;
      if (me[i] >= 2) home++;
    }
    for (let i = 1; i <= 24; i++) {
      const n = me[i];
      if (n >= 2) {
        v += POINT[i];
        if (n > 3) v -= (n - 3) * 1.5;
        if (i <= 12) {
          run++;
          if (run > bestRun) { bestRun = run; runEnd = i; }
        }
      } else {
        run = 0;
        if (n === 1) {
          let miss = 1;
          for (let j = 25; j > 25 - i; j--) {
            if (opp[j]) miss *= 1 - SHOTS[Math.min(24, j - (25 - i))] / 36;
          }
          v -= (1 - miss) * exposed * (25 - i + 6 + 4 * oppHome);
        }
      }
    }
    if (bestRun >= 3) {
      let trapped = 0;
      for (let j = 25; j > 25 - (runEnd - bestRun + 1); j--) trapped += opp[j];
      v += PRIME[Math.min(6, bestRun)] * (trapped ? 1 + 0.25 * Math.min(3, trapped) : 0.2);
    }
    v += opp[BAR] * (4 + home * home * 0.9);
    v -= me[24] * 1.5;
    return v;
  }

  function raceValue(side) {
    let v = -pips(side) + side[OFF] * 5;
    for (let i = 1; i <= 6; i++) {
      if (!side[i]) v -= 1;
      if (side[i] > 4) v -= side[i] - 4;
    }
    return v;
  }

  /* Value of a position for pl, who has just moved. */
  function evaluate(s, pl) {
    const me = s[pl], opp = s[1 - pl];
    if (me[OFF] === 15) return 1000;
    if (opp[OFF] === 15) return -1000;
    if (highest(me) + highest(opp) < 25) return raceValue(me) - raceValue(opp);
    return sideValue(me, opp, 1) - sideValue(opp, me, 0.35) + (me[OFF] - opp[OFF]) * 3;
  }

  /* Pick a play: score every one, then check the best few against all 21
   * replies the opponent could roll. */
  function choose(s, pl, dice, width) {
    const all = plays(s, pl, dice);
    if (all.length < 2) return all.length ? all[0].path : [];
    for (const p of all) p.v = evaluate(p.s, pl);
    all.sort((a, b) => b.v - a.v);
    const short = all.slice(0, width === undefined ? 6 : width);
    if (short.length < 2 || short[0].v === 1000) return all[0].path;
    const foe = 1 - pl;
    let best = short[0], bestV = -Infinity;
    for (const p of short) {
      let sum = 0;
      for (let a = 1; a <= 6; a++) {
        for (let b = 1; b <= a; b++) {
          const replies = plays(p.s, foe, rollToDice(a, b));
          let r = replies.length ? -Infinity : evaluate(p.s, foe);
          for (const q of replies) r = Math.max(r, evaluate(q.s, foe));
          sum -= r * (a === b ? 1 : 2);
        }
      }
      if (sum > bestV) { bestV = sum; best = p; }
    }
    return best.path;
  }

  const api = {
    BAR, OFF, start, clone, pips, canStep, step, isHit, without, legalSteps,
    targets, plays, rollToDice, shutOut, evaluate, choose, maxDice, keyOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Backgammon = api;
})(this);
