// Small panels that open under a button, and the instrument list with its search.
import { has, language, languages, nameIn, t } from './i18n.js';

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

let shut = null; // closes the panel that is open
export const closePanel = () => shut?.();

// Opens `panel` under `button`, in the same positioned box. It closes on Escape, on a
// press outside it, or when the focus moves on.
export function openPanel(button, panel, { onClose } = {}) {
  closePanel();
  const box = button.parentElement;
  box.append(panel);
  button.setAttribute('aria-expanded', 'true');
  panel.style.left = '0';
  const { left, right } = panel.getBoundingClientRect(), room = document.documentElement.clientWidth - 8;
  if (right > room) panel.style.left = `${Math.max(8 - left, room - right)}px`;
  const inside = (node) => panel.contains(node) || button.contains(node);
  const press = (e) => { if (!inside(e.target)) close(false); };
  const keys = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); } };
  const gone = (e) => { if (e.relatedTarget && !inside(e.relatedTarget)) close(false); };
  function close(back) {
    if (shut !== dismiss) return;
    shut = null;
    document.removeEventListener('pointerdown', press, true);
    box.removeEventListener('keydown', keys);
    panel.removeEventListener('focusout', gone);
    panel.remove();
    button.setAttribute('aria-expanded', 'false');
    if (back) button.focus();
    onClose?.();
  }
  const dismiss = () => close(false);
  shut = dismiss;
  document.addEventListener('pointerdown', press, true);
  box.addEventListener('keydown', keys);
  panel.addEventListener('focusout', gone);
  return close;
}

/* ---------- Instruments ---------- */

export const DRUMS = 128; // abcjs's number for the percussion channel
const FAMILIES = Array.from({ length: 16 }, (_, i) => ({ id: `gm.${i}`, list: Array.from({ length: 8 }, (__, j) => i * 8 + j) }));
const GROUPS = [...FAMILIES, { id: 'gm.drums', list: [DRUMS] }];

export const instrumentName = (n) => t(`inst.${n}`);
// The names in the other languages the app speaks.
const otherNames = (n) => Object.keys(languages).filter((code) => code !== language()).map((code) => nameIn(code, `inst.${n}`)).join(' · ');
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

// What people reach for most, first in the panel. From 0, as in %%MIDI program.
const COMMON = [[0, 'piano'], [52, 'choir'], [48, 'strings'], [40, 'violin'], [73, 'flute'], [71, 'clarinet'], [56, 'trumpet'], [24, 'guitar'], [32, 'bass'], [19, 'organ'], [89, 'pad']];
const touch = matchMedia('(pointer: coarse)');

// A button that opens the instruments. text: what it shows; label: whom it is for;
// targets: [{ label, voices, current, several }], the first one chosen at the start;
// copy: { label, program } or nothing; choose(voices, n) gets the choice.
export function instrumentButton({ id, text, label, targets, copy, choose }) {
  const button = el('button', { type: 'button', id, className: 'pick' }, el('span', { textContent: text }));
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', label === text ? text : `${label}: ${text}`);
  button.onclick = () => button.getAttribute('aria-expanded') === 'true' ? closePanel() : openInstruments(button, { id, label, targets, copy, choose });
  return button;
}

function openInstruments(button, { id, label, targets, copy, choose }) {
  const listId = `${id}-list`;
  let target = targets[0];
  const pick = (n) => { close(true); choose(target.voices, n); };

  const chips = COMMON.map(([n, key]) => {
    const b = el('button', { type: 'button', className: 'chip', textContent: t(`quick.${key}`), title: instrumentName(n), onclick: () => pick(n) });
    b.dataset.program = n;
    return b;
  });
  const quick = el('div', { className: 'chips' }, ...chips);
  quick.setAttribute('role', 'group');
  quick.setAttribute('aria-label', t('mix.common'));

  // Whom the choice is for
  const scope = el('div', { className: 'chips apply-to', hidden: targets.length < 2 });
  scope.setAttribute('role', 'group');
  scope.setAttribute('aria-label', t('mix.applyTo'));
  const scopes = targets.map((x) => el('button', { type: 'button', className: 'chip', textContent: x.label, onclick: () => { target = x; show(); } }));
  scope.append(el('span', { className: 'chips-title', textContent: t('mix.applyTo') }), ...scopes);

  const search = el('input', { type: 'search', autocomplete: 'off', spellcheck: false, placeholder: t('mix.find') });
  const list = el('div', { className: 'option-list', id: listId });
  const none = el('p', { className: 'hint', textContent: t('mix.noneFound'), hidden: true });
  for (const [k, v] of Object.entries({ role: 'combobox', 'aria-expanded': 'true', 'aria-controls': listId, 'aria-autocomplete': 'list', 'aria-label': t('mix.find') })) search.setAttribute(k, v);
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  const options = [];
  for (const g of GROUPS) {
    const head = el('div', { className: 'family', textContent: t(g.id), id: `${listId}-${g.id}` });
    const group = el('div', {}, head);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', head.id);
    for (const n of g.list) {
      const others = otherNames(n);
      const option = el('div', { className: 'option', id: `${listId}-${n}` }, el('span', { textContent: instrumentName(n) }), ' ', el('small', { textContent: others }));
      option.setAttribute('role', 'option');
      option.dataset.program = n;
      option.dataset.find = plain(`${instrumentName(n)} ${others} ${t(g.id)} ${n}`);
      option.onclick = () => pick(n);
      options.push(option);
      group.append(option);
    }
    list.append(group);
  }
  const copyBtn = copy && el('button', { type: 'button', className: 'chip copy-voice', textContent: copy.label, onclick: () => pick(copy.program) });
  const shutBtn = el('button', { type: 'button', className: 'quiet', textContent: '✕', onclick: () => close(true) });
  shutBtn.setAttribute('aria-label', t('app.close'));
  const title = el('h2', { textContent: label, id: `${listId}-title` });
  const body = el('div', { className: 'picker-body' }, scope, quick, copyBtn || '', search, none, list);
  const panel = el('div', { className: 'panel picker-panel', tabIndex: -1 }, el('div', { className: 'picker-head' }, title, shutBtn), body);
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', title.id);

  let active = null;
  const shown = () => options.filter((o) => !o.hidden);
  const mark = (option) => {
    active?.classList.remove('active');
    active = option || null;
    if (!active) return search.removeAttribute('aria-activedescendant');
    active.classList.add('active');
    search.setAttribute('aria-activedescendant', active.id);
    if (document.activeElement === search) active.scrollIntoView({ block: 'nearest' });
  };
  const filter = () => {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    // A drum kit is for one voice: a whole choir of drums is never meant.
    for (const o of options) o.hidden = !words.every((w) => o.dataset.find.includes(w)) || (target.several && Number(o.dataset.program) === DRUMS);
    for (const g of list.children) g.hidden = ![...g.querySelectorAll('.option')].some((o) => !o.hidden);
    none.hidden = shown().length > 0;
  };
  function show() {
    scopes.forEach((b, i) => b.setAttribute('aria-pressed', String(targets[i] === target)));
    for (const b of chips) b.setAttribute('aria-pressed', String(Number(b.dataset.program) === target.current));
    for (const o of options) o.setAttribute('aria-selected', String(Number(o.dataset.program) === target.current));
    filter();
    mark(options.find((o) => o.getAttribute('aria-selected') === 'true'));
  }
  search.oninput = () => { filter(); mark(shown()[0]); };
  search.onkeydown = (e) => {
    const at = shown(), i = at.indexOf(active);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, PageDown: i + 8, PageUp: i - 8 }[e.key];
    if (to !== undefined) { e.preventDefault(); mark(at[Math.min(at.length - 1, Math.max(0, to))]); }
    else if (e.key === 'Enter') { e.preventDefault(); if (active) pick(Number(active.dataset.program)); }
  };
  // On an iPhone the keyboard covers the page: the sheet moves up with what is left of it.
  const view = window.visualViewport;
  const lift = () => {
    panel.style.setProperty('--keyboard', `${Math.max(0, Math.round(innerHeight - view.height - view.offsetTop))}px`);
    panel.style.setProperty('--room', `${Math.round(view.height)}px`);
  };
  const close = openPanel(button, panel, { onClose: () => { view?.removeEventListener('resize', lift); view?.removeEventListener('scroll', lift); } });
  if (view) { lift(); view.addEventListener('resize', lift); view.addEventListener('scroll', lift); }
  show();
  // With a finger, the search would bring up the keyboard over the score.
  (touch.matches ? panel : search).focus({ preventScroll: true });
  if (getComputedStyle(panel).position === 'absolute') panel.scrollIntoView({ block: 'nearest' });
}

export const drumName = (pitch) => has(`drum.${pitch}`) ? t(`drum.${pitch}`) : t('drum.other', { pitch });
