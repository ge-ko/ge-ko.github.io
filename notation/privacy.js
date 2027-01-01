// The privacy page in the language chosen in the app. Its own text is English, for browsers without scripts.
import { date, t, translate } from './i18n.js';

translate();
const updated = document.getElementById('updated');
updated.textContent = t('priv.updated', { date: date(`${updated.dataset.date}T12:00`, { dateStyle: 'long' }) });
