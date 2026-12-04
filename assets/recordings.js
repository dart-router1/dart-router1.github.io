(() => {
  const player = document.getElementById('film');
  const studio = document.getElementById('recordings');
  const recordings = {
    tour: {title: 'Installation and routing', duration: '60 s', description: 'Follow installation, routing, fallback, recovery and uninstall on two hosts.', terminal: 'product-poster', full: 'tour-poster'},
    failover: {title: 'Transport cut and recovery', duration: '27 s', description: 'The path between the two running DART agents is cut and restored while native DDS connectivity remains available.', terminal: 'failure-product-poster', full: 'failover-poster'}
  };
  let film = 'tour';
  let view = 'terminal';
  function select(newFilm, newView) {
    if (film === newFilm && view === newView) return;
    film = newFilm;
    view = newView;
    const info = recordings[film];
    player.pause();
    player.poster = 'assets/' + info[view] + '.jpg';
    player.src = 'assets/' + film + (view === 'terminal' ? '-terminal' : '') + '.mp4';
    player.setAttribute('aria-label', info.title + ' recording');
    document.getElementById('film-title').textContent = info.title;
    document.getElementById('film-duration').textContent = info.duration;
    document.getElementById('film-desc').textContent = info.description;
    for (const button of studio.querySelectorAll('[data-film]')) button.setAttribute('aria-pressed', String(button.dataset.film === film));
    for (const button of studio.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
  for (const button of studio.querySelectorAll('[data-film]')) button.addEventListener('click', () => select(button.dataset.film, view));
  for (const button of studio.querySelectorAll('[data-view]')) button.addEventListener('click', () => select(film, button.dataset.view));
  document.querySelector('[data-open-failover]')?.addEventListener('click', () => select('failover', 'terminal'));
})();
