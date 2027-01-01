// Tells screen readers what happened. The two regions are always on the page, because
// one that appears together with its text is often not read.
const regions = {};
for (const [kind, role] of [['info', 'status'], ['error', 'alert']]) {
  const e = document.createElement('div');
  e.className = 'unseen';
  e.setAttribute('role', role);
  document.body.append(e);
  regions[kind] = e;
}
export function announce(text, kind = 'info') {
  const region = regions[kind] || regions.info;
  region.textContent = '';
  if (text) setTimeout(() => { region.textContent = text; }, 50); // the same words twice are two messages
}
