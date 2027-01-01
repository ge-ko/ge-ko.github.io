// The assistant's panel. assistant.js knows the providers; this asks, shows the answer
// as it comes, and puts it into the document once abccheck.js has found its music sound.
import { findAbcFences } from './abc.js';
import { checkMarkdown } from './abccheck.js';
import { ENGINE_SIZE, askDevice, askService, deviceModelsKept, deviceReady, dropDeviceModels, forgetKey, instructions, keepKey, keyOf, listModels, question, roughTokens, services, weigh } from './assistant.js';
import { language, number, onLanguage, t } from './i18n.js';
import { announce } from './live.js';
import { choice, keepChoice } from './store.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};
const megabytes = (bytes) => t('ai.megabytes', { n: number(Math.round(bytes / 1e6)) });

// app gives: doc() -> { text, from, to } or null, from and to being the selection;
// render(text, box), which shows Markdown; put(from, to, text), which changes the
// document; open(text), which opens a new one and resolves to false when it did not.
export function setUpAssistant(app) {
  const ui = Object.fromEntries(['assistant', 'assistantBtn', 'aiClose', 'aiSetup', 'aiProvider', 'aiDeviceOff', 'aiKeyBox', 'aiKey', 'aiForget', 'aiKeyPlain', 'aiKeyLink', 'aiModel', 'aiModelHint', 'aiDevice', 'aiDrop',
    'aiForm', 'aiPrompt', 'aiContext', 'aiContextRow', 'aiSize', 'aiAgree', 'aiAgreeRow', 'aiSearch', 'aiSearchRow', 'aiSend', 'aiStop', 'aiStatus', 'aiLoad',
    'aiReply', 'aiText', 'aiPreview', 'aiSources', 'aiActions', 'aiProblems'].map((id) => [id, $(id)]));
  const modes = [...document.querySelectorAll('[name=aiMode]')];

  let provider = Object.hasOwn(services, choice('assistant.provider', '')) && services[choice('assistant.provider')].offered !== false ? choice('assistant.provider') : 'openai';
  const models = new Map(); // provider -> what it offers, once it has told
  let device; // what deviceReady() said; undefined until asked
  let kept = [];
  let running = null; // the AbortController of the question under way
  let reply = null; // { text, sources, stop, mode, prompt, context }
  const mode = () => modes.find((m) => m.checked).value;

  function say(text, kind = 'info', quiet = false) {
    ui.aiStatus.textContent = text;
    ui.aiStatus.hidden = !text;
    ui.aiStatus.dataset.kind = kind;
    if (!quiet) announce(text, kind);
  }

  /* ---------- Provider, key, model ---------- */

  function drawSetup() {
    const s = services[provider];
    ui.aiProvider.replaceChildren(...Object.entries(services).map(([id, p]) => Object.assign(new Option(p.name || t('ai.onDevice'), id), { disabled: p.offered === false })));
    ui.aiDeviceOff.hidden = services.device.offered !== false;
    ui.aiProvider.value = provider;
    ui.aiKeyBox.hidden = Boolean(s.device);
    ui.aiDevice.hidden = !s.device;
    ui.aiSearchRow.hidden = !s.search;
    if (!s.device) {
      ui.aiKey.value = keyOf(provider);
      ui.aiKey.setAttribute('aria-label', t('ai.keyOf', { name: s.name }));
      ui.aiKeyPlain.textContent = t('ai.keyPlain', { name: s.name });
      ui.aiKeyLink.textContent = t('ai.getKey', { name: s.name });
      ui.aiKeyLink.href = s.keyUrl;
      ui.aiForget.hidden = !keyOf(provider);
    }
    drawModels();
    drawSend();
  }
  function drawModels(hint = '') {
    const s = services[provider], wanted = choice(`assistant.model.${provider}`, '');
    let options;
    if (s.device) {
      options = s.models.map((m) => {
        const size = device?.small === false ? m.large : m.small;
        const o = new Option([m.name, size ? megabytes(size) : t('ai.tooNew'), m.english && t('ai.englishOnly'), kept.includes(m.id) && t('ai.downloaded')].filter(Boolean).join(' · '), m.id);
        o.disabled = !size;
        return o;
      });
    } else options = (models.get(provider) || s.fallback).map((id) => new Option(id, id));
    ui.aiModel.replaceChildren(...options);
    if (options.some((o) => o.value === wanted && !o.disabled)) ui.aiModel.value = wanted;
    else if (s.device) ui.aiModel.value = s.models[1].id;
    ui.aiModelHint.textContent = hint || (s.device ? device === null ? t('ai.noGpu') : t('ai.deviceHint', { engine: megabytes(ENGINE_SIZE) }) : models.has(provider) ? '' : t('ai.shortList'));
    ui.aiModelHint.hidden = !ui.aiModelHint.textContent;
    ui.aiDrop.hidden = !kept.length;
  }
  // The list needs the key, so nothing is asked before there is one.
  async function fetchModels() {
    const id = provider;
    if (services[id].device || models.has(id) || !keyOf(id)) return;
    try {
      const list = await listModels(id);
      if (list) models.set(id, list);
      if (provider === id) drawModels();
    } catch (e) {
      if (provider === id) drawModels(`${e.message} ${t('ai.shortList')}`);
    }
  }
  async function lookAtDevice() {
    if (!services[provider].device) return;
    device ??= await deviceReady();
    kept = await deviceModelsKept().catch(() => []);
    drawModels();
    drawSend();
  }
  ui.aiProvider.onchange = () => {
    provider = ui.aiProvider.value;
    keepChoice('assistant.provider', provider);
    say('');
    drawSetup();
    drawSize();
    fetchModels();
    lookAtDevice();
  };
  ui.aiKey.onchange = () => {
    keepKey(provider, ui.aiKey.value);
    models.delete(provider);
    drawSetup();
    fetchModels();
  };
  ui.aiForget.onclick = () => {
    forgetKey(provider);
    models.delete(provider);
    drawSetup();
    say(t('ai.forgotten', { name: services[provider].name }));
    ui.aiKey.focus();
  };
  ui.aiModel.onchange = () => { keepChoice(`assistant.model.${provider}`, ui.aiModel.value); drawSend(); };
  ui.aiDrop.onclick = async () => { await dropDeviceModels(); await lookAtDevice(); say(t('ai.dropped')); ui.aiModel.focus(); };

  /* ---------- What goes along ---------- */

  function context() {
    const doc = app.doc();
    if (!doc || !ui.aiContext.checked) return null;
    return doc.to > doc.from ? { text: doc.text.slice(doc.from, doc.to), selection: true } : { text: doc.text, selection: false };
  }
  function drawSize() {
    const doc = app.doc();
    ui.aiContextRow.hidden = !doc;
    const c = context(), weight = c ? weigh(provider, c.text) : 'fine';
    ui.aiSize.hidden = !doc;
    ui.aiSize.textContent = !c ? t('ai.sendsNothing') : [t(c.selection ? 'ai.sendsSelection' : 'ai.sendsDocument', { chars: number(c.text.length), tokens: number(roughTokens(c.text)) }),
      weight === 'refuse' && t('ai.tooMuch'), weight === 'ask' && t(services[provider].device ? 'ai.muchDevice' : 'ai.much')].filter(Boolean).join(' ');
    ui.aiSize.dataset.kind = weight === 'fine' ? 'info' : 'error';
    ui.aiAgreeRow.hidden = weight !== 'ask';
    if (weight !== 'ask') ui.aiAgree.checked = false;
    return weight;
  }
  ui.aiContext.onchange = drawSize;
  document.addEventListener('selectionchange', () => { if (!ui.assistant.hidden) drawSize(); });
  ui.aiPrompt.addEventListener('focus', drawSize);

  function drawSend() {
    const s = services[provider], m = s.device && s.models.find((x) => x.id === ui.aiModel.value);
    const toLoad = m && !kept.includes(m.id) ? (device?.small === false ? m.large : m.small) + ENGINE_SIZE : 0;
    ui.aiSend.textContent = toLoad ? t('ai.downloadAndAsk', { size: megabytes(toLoad) }) : t(mode() === 'write' ? 'ai.write' : 'ai.ask');
    ui.aiSend.disabled = Boolean(running) || (s.device && device === null);
    ui.aiStop.hidden = !running;
    ui.aiPrompt.placeholder = t(mode() === 'write' ? 'ai.promptWrite' : 'ai.promptAsk');
  }
  for (const m of modes) m.onchange = drawSend;

  /* ---------- Asking ---------- */

  async function ask({ prompt, mode: how, context: c, model: last, provider: lastProvider }, again = '') {
    const id = provider, s = services[id], model = lastProvider === id ? last : ui.aiModel.value;
    if (running) return;
    if (!s.device && !keyOf(id)) {
      ui.aiSetup.open = true;
      say(t('ai.needKey', { name: s.name }), 'error');
      return ui.aiKey.focus();
    }
    running = new AbortController();
    const mine = running;
    reply = null;
    drawReply();
    drawSend();
    ui.aiStop.focus();
    say(t(s.device ? 'ai.starting' : 'ai.asking', { name: s.name || '' }));
    const options = { model, system: instructions(how), prompt: question(prompt, c) + again, search: s.search && ui.aiSearch.checked };
    const show = (text) => {
      if (!ui.aiText.textContent) say(t('ai.writing'), 'info', true);
      ui.aiReply.hidden = ui.aiText.hidden = false;
      const low = ui.aiText.scrollHeight - ui.aiText.scrollTop - ui.aiText.clientHeight < 40;
      ui.aiText.textContent = text;
      if (low) ui.aiText.scrollTop = ui.aiText.scrollHeight;
    };
    const load = (part) => {
      ui.aiLoad.hidden = part === null;
      ui.aiLoad.value = part || 0;
      say(part === null ? t('ai.thinking') : t('ai.loading', { percent: number(Math.round(part * 100)) }), 'info', true);
    };
    try {
      const got = s.device ? await askDevice({ ...options, small: device?.small !== false }, show, mine.signal, load) : await askService(id, options, show, mine.signal);
      reply = { ...got, text: unwrap(got.text), mode: how, prompt, context: c, model, provider: id };
      say({ long: t('ai.cutLong'), cut: t('ai.cutOff'), refused: t('ai.refusedPart') }[got.stop] || t('ai.done'), got.stop === 'done' ? 'info' : 'error');
    } catch (e) {
      const text = ui.aiText.textContent;
      if (text) reply = { text: unwrap(text), sources: new Map(), stop: 'stopped', mode: how, prompt, context: c, model, provider: id };
      if (e.name === 'AbortError') say(t('ai.stopped')); else say(e.message, 'error');
      if (!reply) ui.aiPrompt.focus();
    } finally {
      running = null;
      ui.aiLoad.hidden = true;
      if (s.device) await lookAtDevice();
      drawReply();
      drawSend();
      if (reply) ui.aiActions.querySelector('button:not(:disabled)')?.focus();
    }
  }
  // Models like to wrap a whole document in a fence of its own.
  const unwrap = (text) => text.trim().replace(/^```(?:markdown|md)\s*\n([\s\S]*)\n```$/i, '$1').trim();

  ui.aiForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const prompt = ui.aiPrompt.value.trim(), weight = drawSize();
    if (!prompt) { say(t('ai.noPrompt'), 'error'); return ui.aiPrompt.focus(); }
    if (weight === 'refuse') return say(t('ai.tooMuch'), 'error');
    if (weight === 'ask' && !ui.aiAgree.checked) { say(t('ai.agreeFirst'), 'error'); return ui.aiAgree.focus(); }
    ask({ prompt, mode: mode(), context: context() });
  });
  ui.aiPrompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ui.aiForm.requestSubmit(); }
  });
  ui.aiStop.onclick = () => running?.abort();

  /* ---------- The answer ---------- */

  function drawReply() {
    ui.aiReply.hidden = !reply;
    ui.aiProblems.hidden = true;
    ui.aiText.hidden = Boolean(reply);
    ui.aiPreview.hidden = ui.aiActions.hidden = ui.aiSources.hidden = !reply;
    ui.aiPreview.replaceChildren();
    if (!reply) { ui.aiText.textContent = ''; return; }
    app.render(reply.text, ui.aiPreview);
    ui.aiSources.hidden = !reply.sources.size;
    ui.aiSources.replaceChildren(el('h3', { textContent: t('ai.sources') }), el('ul', {}, ...[...reply.sources].filter(([url]) => /^https?:/.test(url)).map(([url, title]) => el('li', {}, el('a', { href: url, textContent: title, target: '_blank', rel: 'noopener noreferrer' })))));
    drawActions();
  }
  function drawActions() {
    const doc = app.doc(), button = (id, run, off = false) => el('button', { type: 'button', textContent: t(id), onclick: run, disabled: off });
    const here = reply.mode === 'write'
      ? [button('ai.openNew', openNew), button('ai.appendDoc', append, !doc)]
      : [button('ai.insert', insert, !doc), button('ai.replace', replace, !doc || doc.to <= doc.from), button('ai.append', append, !doc)];
    here[0].className = 'primary';
    ui.aiActions.replaceChildren(...here, button('ai.copy', copy), button('ai.retry', () => ask(reply)));
  }
  // The selection decides whether Replace can be used.
  document.addEventListener('selectionchange', () => {
    if (ui.assistant.hidden || !reply || reply.mode === 'write' || running) return;
    const doc = app.doc(), off = !doc || doc.to <= doc.from, b = ui.aiActions.children[1];
    if (b && b.disabled !== off) b.disabled = off;
  });

  // Nothing goes into a document before the music that would be new in it has been checked.
  function sound(after, before = '') {
    const bad = checkMarkdown(after, new Set(findAbcFences(before).map((f) => f.content)));
    ui.aiProblems.hidden = !bad.length;
    if (!bad.length) return true;
    const words = (p) => t(p.id, p.values);
    ui.aiProblems.replaceChildren(el('h3', { textContent: t('ai.badMusic') }),
      ...bad.flatMap(({ block, problems }) => [el('ul', {}, ...problems.map((p) => el('li', { textContent: words(p) }))), el('pre', { textContent: block, lang: '', tabIndex: 0 })]),
      el('button', { type: 'button', textContent: t('ai.askFix'), onclick: () => ask(reply, `\n\nYour last answer was:\n\n${reply.text}\n\nIts ABC has these mistakes. Give the whole answer again with them corrected:\n${bad.flatMap((b) => b.problems.map(words)).join('\n')}`) }));
    announce(t('ai.badMusic'), 'error');
    ui.aiProblems.scrollIntoView({ block: 'nearest' });
    ui.aiProblems.querySelector('button').focus();
    return false;
  }
  function change(from, to, text) {
    const { text: old } = app.doc();
    if (!sound(old.slice(0, from) + text + old.slice(to), old)) return;
    app.put(from, to, text);
    say(t('ai.inserted'));
    drawActions();
  }
  // Within a block of ABC, only the inside of a reply that is one block belongs there.
  function fitting(at) {
    const { text } = app.doc(), line = text.slice(0, at).split('\n').length - 1;
    const inside = findAbcFences(text).some((f) => line >= f.first && line < f.end);
    const only = reply.text.match(/^```abc[^\n]*\n([\s\S]*?)\n?```$/);
    return inside && only ? only[1] : reply.text;
  }
  function insert() {
    const { text, to } = app.doc();
    const piece = fitting(to), block = /\n|^```|^#/.test(piece) && piece === reply.text;
    const before = text.slice(0, to), after = text.slice(to);
    // Blocks stand on lines of their own.
    const lead = !block || !before || /\n\n$/.test(before) ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const tail = !block || /^\n\n/.test(after) ? '' : !after || after.startsWith('\n') ? '\n' : '\n\n';
    change(to, to, lead + piece + tail);
  }
  function replace() {
    const { from, to } = app.doc();
    change(from, to, fitting(from));
  }
  function append() {
    const { text } = app.doc(), end = text.trimEnd().length;
    const title = reply.prompt.split('\n')[0].replace(/[#*_`[\]<>]/g, '').trim(), head = /^#{1,6}\s/.test(reply.text) ? '' : `## ${title.length > 60 ? `${title.slice(0, 57)}…` : title}\n\n`;
    change(end, text.length, `${end ? '\n\n' : ''}${head}${reply.text}\n`);
  }
  async function openNew() {
    if (!sound(reply.text)) return;
    if (await app.open(`${reply.text}\n`)) { say(t('ai.opened')); drawActions(); drawSize(); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(reply.text); say(t('set.copied')); } catch { say(t('ai.noCopy'), 'error'); }
  }

  /* ---------- Opening and closing ---------- */

  function toggle(open = ui.assistant.hidden) {
    ui.assistant.hidden = !open;
    document.body.toggleAttribute('data-assistant', open);
    ui.assistantBtn.setAttribute('aria-expanded', String(open));
    if (!open) return ui.assistantBtn.focus();
    drawSetup();
    drawSize();
    fetchModels();
    lookAtDevice();
    if (!services[provider].device && !keyOf(provider)) { ui.aiSetup.open = true; ui.aiProvider.focus(); } else ui.aiPrompt.focus();
  }
  ui.assistantBtn.onclick = () => toggle();
  ui.aiClose.onclick = () => toggle(false);
  ui.assistant.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    if (running) running.abort(); else toggle(false);
  });
  onLanguage(() => {
    ui.assistant.lang = language();
    say('', 'info', true);
    drawSetup();
    drawSize();
    if (!running) drawReply();
  });
  // Another document: the actions depend on there being one.
  return { refresh() { if (!ui.assistant.hidden) { drawSize(); if (reply && !running) drawActions(); } } };
}
