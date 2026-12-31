// Zweite Adresse: eisenhornator.fglab.dev liefert dieselbe App wie eisenhornator.web.app.
// Reicht nur durch, daher ist jede Veröffentlichung sofort auch hier live.
export default {
  fetch(request) {
    const url = new URL(request.url);
    url.hostname = 'eisenhornator.web.app';
    return fetch(new Request(url, request));
  },
};
