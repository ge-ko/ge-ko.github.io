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

// A button that shows the instrument and opens the list. choose(n) gets the new one.
export function instrumentButton({ id, current, label, choose }) {
  const button = el('button', { type: 'button', id, className: 'pick' }, el('span', { textContent: instrumentName(current) }));
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', `${label}: ${instrumentName(current)}`);
  button.onclick = () => {
    if (button.getAttribute('aria-expanded') === 'true') return closePanel();
    const listId = `${id}-list`;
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
        option.setAttribute('aria-selected', String(n === current));
        option.dataset.find = plain(`${instrumentName(n)} ${others} ${t(g.id)} ${n}`);
        option.onclick = () => pick(n);
        options.push(option);
        group.append(option);
      }
      list.append(group);
    }
    const close = openPanel(button, el('div', { className: 'panel picker-panel' }, search, none, list));
    const pick = (n) => { close(true); if (n !== current) choose(n); };
    let active = null;
    const shown = () => options.filter((o) => !o.hidden);
    const mark = (option) => {
      active?.classList.remove('active');
      active = option || null;
      if (!active) return search.removeAttribute('aria-activedescendant');
      active.classList.add('active');
      search.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    };
    search.oninput = () => {
      const words = plain(search.value).split(/\s+/).filter(Boolean);
      for (const o of options) o.hidden = !words.every((w) => o.dataset.find.includes(w));
      for (const g of list.children) g.hidden = ![...g.querySelectorAll('.option')].some((o) => !o.hidden);
      none.hidden = shown().length > 0;
      mark(shown()[0]);
    };
    search.onkeydown = (e) => {
      const at = shown(), i = at.indexOf(active);
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, PageDown: i + 8, PageUp: i - 8 }[e.key];
      if (to !== undefined) { e.preventDefault(); mark(at[Math.min(at.length - 1, Math.max(0, to))]); }
      else if (e.key === 'Enter') { e.preventDefault(); if (active) pick(Number(active.id.split('-').pop())); }
    };
    search.focus({ preventScroll: true });
    mark(options.find((o) => o.getAttribute('aria-selected') === 'true'));
    active?.scrollIntoView({ block: 'center' });
  };
  return button;
}

export const drumName = (pitch) => has(`drum.${pitch}`) ? t(`drum.${pitch}`) : t('drum.other', { pitch });
