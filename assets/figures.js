(() => {
  'use strict';
  const data = window.DART_FIGURES;
  const NS = 'http://www.w3.org/2000/svg';
  const tones = {'Cyclone': '#45454d', 'Fast': '#73737c', 'Zenoh-router': '#8d8d96'};
  const thresholds = {control: 15, state: 50, perception: 100, log: null};
  const linkNames = {wifi: 'Wi-Fi', packet: 'packet-limited Ethernet', byte: 'byte-limited Ethernet'};
  const number = new Intl.NumberFormat('en', {maximumFractionDigits: 3});
  const fmt = n => number.format(n);
  const ageLabel = new Intl.NumberFormat('en', {maximumFractionDigits: 2});
  const titleCase = s => s === 'log' ? 'Logs' : s[0].toUpperCase() + s.slice(1);
  const name = s => s === 'Zenoh-router' ? s : s + ' DDS';
  const median = a => {
    const sorted = [...a].sort((x, y) => x - y);
    const mid = (sorted.length - 1) / 2;
    return (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2;
  };

  function svgElement(type, props = {}, text = '') {
    const element = document.createElementNS(NS, type);
    for (const [attr, value] of Object.entries(props)) element.setAttribute(attr, value);
    if (text) element.textContent = text;
    return element;
  }

  function text(svg, x, y, label, css = '', anchor = 'start') {
    svg.append(svgElement('text', {x, y, class: css, 'text-anchor': anchor}, label));
  }

  function line(svg, x1, y1, x2, y2, css) {
    svg.append(svgElement('line', {x1, y1, x2, y2, class: css}));
  }

  function comparatorLabel(svg, x, y, label, css, narrow) {
    if (!narrow || !/[ -]/.test(label)) return text(svg, x, y, label, css, 'middle');
    const parts = label === 'Zenoh-router' ? ['Zenoh', 'router'] : label.split(/[ -]/);
    for (const [index, part] of parts.entries()) text(svg, x, y + index * 12, part, css, 'middle');
  }

  function point(svg, props, label, keyboard = false) {
    const dot = svgElement('circle', props);
    dot.append(svgElement('title', {}, label));
    if (keyboard) {
      dot.setAttribute('tabindex', '0');
      dot.setAttribute('aria-label', label);
    }
    svg.append(dot);
  }

  function connectSampleControls(browser, dots, select) {
    const series = browser.querySelector('[data-sample-run]');
    const slider = browser.querySelector('[data-sample-index]');
    const reading = browser.querySelector('[data-sample-reading]');
    const previousRun = series.value;
    const previousIndex = Number(slider.value);
    const runs = new Map();
    for (const dot of dots) {
      const run = dot.dataset.run;
      if (!runs.has(run)) runs.set(run, []);
      runs.get(run).push(dot);
    }
    browser.hidden = !runs.size;
    if (!runs.size) return;
    series.replaceChildren(...Array.from(runs.keys(), run => new Option(run, run)));
    if (runs.has(previousRun)) series.value = previousRun;
    function show(dot) {
      const run = dot.dataset.run;
      series.value = run;
      slider.max = runs.get(run).length;
      slider.value = dot.dataset.index;
      const value = 'Sample ' + slider.value + ' of ' + slider.max + ' · ' + dot.dataset.age;
      slider.setAttribute('aria-valuetext', value);
      reading.textContent = value;
    }
    const initial = runs.get(series.value);
    show(initial[runs.has(previousRun) ? Math.min(previousIndex, initial.length) - 1 : 0]);
    function inspectCurrent() {
      select(runs.get(series.value)[Number(slider.value) - 1]);
    }
    series.onchange = () => { slider.value = 1; inspectCurrent(); };
    slider.oninput = inspectCurrent;
    browser.ontoggle = () => { if (browser.open) inspectCurrent(); };
    return show;
  }

  function enableInspection(svg, inspect, browser) {
    const points = [...svg.querySelectorAll('circle.observation')].map(dot => ({
      dot, x: dot.cx.baseVal.value, y: dot.cy.baseVal.value,
    }));
    let active, updateControls;
    function select(dot) {
      if (!dot || active === dot) return;
      active?.classList.remove('inspected');
      active = dot;
      active.classList.add('inspected');
      inspect.textContent = (browser ? 'Sample · ' : 'Inspected point · ') + dot.querySelector('title').textContent;
      updateControls?.(dot);
    }
    function nearest(event) {
      if (event.type === 'pointermove' && event.pointerType === 'touch') return;
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const cursor = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      let distance = (24 / Math.hypot(matrix.a, matrix.b)) ** 2;
      let closest;
      for (const {dot, x, y} of points) {
        const squared = (cursor.x - x) ** 2 + (cursor.y - y) ** 2;
        if (squared <= distance) {
          distance = squared;
          closest = dot;
        }
      }
      select(closest);
    }
    if (browser) {
      updateControls = connectSampleControls(browser, points.map(p => p.dot), select);
      if (browser.open && updateControls) browser.ontoggle();
    }
    svg.addEventListener('pointermove', nearest);
    svg.addEventListener('click', event => {
      if (event.detail === 0) select(event.target.closest('circle.observation'));
      else nearest(event);
    });
    svg.addEventListener('focusin', event => select(event.target.closest('circle.observation')));
  }

  function axis(svg, left, right, ticks, scale, label, formatted = fmt) {
    text(svg, left, 17, label, 'axis-name');
    for (const tick of ticks) {
      const y = scale(tick);
      line(svg, left, y, right, y, 'figure-grid');
      text(svg, left - 7, y + 4, formatted(tick), 'tick', 'end');
    }
  }

  function age(fig, svg, width, filters, inspect) {
    const {link, middleware, load, traffic} = filters;
    const deadline = thresholds[traffic];
    const condition = (load === 'high' ? 'On loaded ' : 'With headroom on ') + linkNames[link];
    fig.querySelector('.experiment-question').textContent = deadline === null
      ? condition + ', what share of scheduled log samples went unreceived?'
      : condition + ', what share of scheduled ' + titleCase(traffic) + ' samples arrived within ' + deadline + ' ms of planned publication?';
    const runs = load === 'high' ? data.age[link]?.[traffic] : null;
    const budgetKey = fig.querySelector('[data-age-budget]');
    budgetKey.hidden = deadline === null || !runs;
    const acquisition = traffic === 'control' ? ' · DDS DEADLINE set to 5 ms during capture' : '';
    budgetKey.textContent = budgetKey.hidden ? '' : deadline + ' ms ' + titleCase(traffic) + ' application-age budget' + acquisition;
    if (!runs) {
      fig.querySelector('[data-figure-title]').textContent = 'Figure 4 covers the loaded workload';
      svg.replaceChildren();
      inspect.textContent = 'The archive has no age scatter for the headroom workload.';
      return;
    }

    const methods = [...(middleware === 'both' ? ['Cyclone', 'Fast'] : [middleware]), 'Zenoh-router'];
    const labels = methods.map(name);
    const fraction = method => median(runs[method].map(run =>
      100 * (deadline === null ? run.missing : run.onTime) / run.planned));
    const shares = methods.filter(method => method !== 'Zenoh-router')
      .map(method => fmt(fraction(method)) + '% of ' + name(method)).join(' and ');
    fig.querySelector('[data-figure-title]').textContent = deadline === null
      ? shares + ' log samples went unreceived'
      : shares + ' ' + titleCase(traffic) + ' samples met ' + deadline + ' ms';

    const left = 61, right = width - 12, top = 85, bottom = 287;
    const slot = (right - left) / labels.length;
    const x = index => left + slot * (index + .5);
    const y = ms => bottom - (Math.log10(Math.max(.1, ms)) + 1) * (bottom - top) / 6;
    svg.append(svgElement('rect', {x: left, y: 28, width: right - left, height: 43, class: 'figure-band'}));
    svg.append(svgElement('rect', {x: left, y: bottom - 7, width: right - left, height: 14, class: 'figure-band'}));
    text(svg, left + 6, 43, 'Unreceived (%)', 'tick');
    axis(svg, left, right, [.1, 1, 10, 100, 1000, 10000, 100000], y, 'Scheduled age (ms)');
    if (deadline !== null) {
      line(svg, left, y(deadline), right, y(deadline), 'figure-boundary');
    }

    for (const [index, method] of methods.entries()) {
      const group = runs[method];
      const share = median(group.map(run => 100 * run.missing / run.planned));
      text(svg, x(index), 60, fmt(share) + '%', 'tick', 'middle');
      for (const [repeat, run] of group.entries()) {
        const runX = x(index) + (repeat - (group.length - 1) / 2) * Math.min(11, slot / 9);
        const runName = name(method) + ' · repeat ' + run.repeat;
        run.ages.forEach((sample, dot) => {
          const jitter = ((dot * 17) % 11 - 5) * .7;
          const sampleAge = ageLabel.format(sample) + ' ms scheduled age';
          point(svg, {
            cx: runX + jitter, cy: Math.max(top, y(sample)), r: 2.2,
            fill: tones[method], 'fill-opacity': .43, class: 'observation',
            'data-run': runName, 'data-index': dot + 1, 'data-age': sampleAge,
          }, runName + ' · ' + sampleAge);
        });
      }
    }
    labels.forEach((label, i) =>
      comparatorLabel(svg, x(i), bottom + 17, label, 'tick', slot < 84));
    inspect.textContent = 'Hover or tap a dot, or browse samples below.';
    svg.setAttribute('aria-label', 'Logarithmic sample-age scatter by comparator. DART measurements pending.');
  }

  function capacity(fig, svg, width, filters, inspect) {
    const {link, middleware, metric} = filters;
    const source = data.capacity[link];
    const methods = [middleware, 'Zenoh-router'];
    const rate = metric === 'rate';
    const outcome = rate ? 'the delivered sample rate' : 'the 99th-percentile age of received samples';
    fig.querySelector('.experiment-question').textContent =
      'How does ' + outcome + ' change as offered load rises on ' + linkNames[link] + '?';
    const column = rate ? 2 : 3;
    const highestLoad = source[middleware].at(-1);
    const unit = rate ? '×C₀' : ' ms';
    const claim = 'At ' + fmt(highestLoad[0]) + '× the reference input rate, ' + name(middleware);
    fig.querySelector('[data-curve-baseline]').textContent = name(middleware);
    fig.querySelector('[data-figure-title]').textContent = rate
      ? claim + ' delivered ' + fmt(highestLoad[column]) + '× the reference rate'
      : claim + ' reached ' + fmt(highestLoad[column]) + ' ms p99 age';
    const left = 62, right = width - 15, top = 40, bottom = 270;
    const x = n => left + (n - .45) / 2.6 * (right - left);
    const logarithms = methods.flatMap(method => source[method].map(row => Math.log10(row[3])));
    const range = [Math.floor(Math.min(...logarithms)), Math.ceil(Math.max(...logarithms))];
    const ticks = rate ? [0, 1, 2, 3]
      : Array.from({length: range[1] - range[0] + 1}, (_, idx) => 10 ** (range[0] + idx));
    const y = n => rate ? bottom - n / 3.12 * (bottom - top)
      : bottom - (Math.log10(n) - range[0]) / (range[1] - range[0]) * (bottom - top);
    axis(svg, left, right, ticks, y, rate ? 'Delivered rate (×C₀)' : 'Received-only p99 age (ms)');
    line(svg, x(1), top, x(1), bottom, 'figure-boundary');
    for (const n of [.5, 1, 1.5, 2, 2.5, 3]) {
      text(svg, x(n), bottom + 21, n.toFixed(1), 'tick', 'middle');
    }
    text(svg, (left + right) / 2, bottom + 42, 'Offered load (×C₀)', 'axis-name', 'middle');

    for (const method of methods) {
      const rows = source[method];
      svg.append(svgElement('polyline', {
        points: rows.map(row => x(row[1]) + ',' + y(row[column])).join(' '),
        stroke: tones[method], 'stroke-dasharray': method === 'Zenoh-router' ? '5 5' : 'none',
        class: 'capacity-line',
      }));
      for (const row of rows) {
        point(svg, {
          cx: x(row[1]), cy: y(row[column]), r: 3.5,
          fill: '#fff', stroke: tones[method], 'stroke-width': 2, class: 'observation',
        }, name(method) + ' · ' + fmt(row[1]) + '×C₀ offered · ' + (rate ? fmt(row[column]) : ageLabel.format(row[column])) + unit, true);
      }
    }
    inspect.textContent = 'Hover, tap or focus a point to inspect its measured value.';
    svg.setAttribute('aria-label', 'Capacity sweep. Solid line ' + name(middleware) +
      ', dashed line Zenoh-router. DART measurements pending.');
  }

  function connect(id, draw) {
    const fig = document.getElementById(id);
    const form = fig.querySelector('form');
    const settings = fig.querySelector('.figure-settings');
    const compact = window.matchMedia('(max-width: 720px)');
    settings.open = !compact.matches;
    const body = fig.querySelector('.figure-body');
    const frame = fig.querySelector('.figure-plot');
    const inspect = fig.querySelector('output');
    const sampleBrowser = fig.querySelector('.sample-browser');
    let previousWidth = 0;
    function render() {
      const width = Math.max(220, frame.clientWidth);
      previousWidth = width;
      const choices = Object.fromEntries(new FormData(form));
      fig.querySelector('[data-figure-condition]').textContent =
        [...form.querySelectorAll('select')].map(control => {
          const option = control.selectedOptions[0];
          return option.dataset.condition || option.textContent;
        }).join(' · ');
      const svg = svgElement('svg', {viewBox: '0 0 ' + width + ' 324', role: sampleBrowser ? 'img' : 'group'});
      frame.replaceChildren(svg);
      draw(fig, svg, width, choices, inspect);
      enableInspection(svg, inspect, sampleBrowser);
      svg.toggleAttribute('hidden', svg.childElementCount === 0);
    }
    settings.hidden = body.hidden = false;
    form.addEventListener('change', render);
    new ResizeObserver(() => {
      if (Math.max(220, frame.clientWidth) !== previousWidth) render();
    }).observe(frame);
    render();
  }

  connect('age-figure', age);
  connect('capacity-figure', capacity);
})();
