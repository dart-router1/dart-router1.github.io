(() => {
  'use strict';

  const tour = document.querySelector('#packet-tour');
  const board = tour.querySelector('.network-scene');
  const orderTrace = board.querySelector('.order-trace');
  const orderRows = board.querySelectorAll('.order-map li[data-sample]');
  const play = tour.querySelector('.play-tour');
  const tabs = [...tour.querySelectorAll('[data-step]')];
  const navigation = tour.querySelector('.tour-navigation');
  const previous = tour.querySelector('[data-tour-previous]');
  const next = tour.querySelector('[data-tour-next]');
  const replay = tour.querySelector('[data-tour-replay]');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const nodes = Object.fromEntries(
    ['writer', 'dart-tx', 'dart-lane', 'dart-rx', 'native-lane', 'reader'].map(
      name => [name, board.querySelector('.' + name)],
    ),
  );
  const field = name => tour.querySelector('[data-' + name + ']');
  const packets = {
    L: {writer: 'Logs Writer', socket: 'Logs socket', due: Infinity},
    S: {writer: 'State Writer', socket: 'State socket', due: 54},
    C: {writer: 'Control Writer', socket: 'Control socket', due: 23},
    C1: {writer: 'Control Writer A', socket: 'Control socket A', due: 15},
    C2: {writer: 'Control Writer B', socket: 'Control socket B', due: 19},
  };
  const arrivalOrder = ['L', 'S', 'C'];
  const deadlineOrder = [...arrivalOrder].sort((a, b) => packets[a].due - packets[b].due);
  const bundle = ['C1', 'C2'];
  const failureScene = {
    writer: 'Control Writer',
    frames: [
      {
        title: 'The Writer sends C1 through DART.',
        detail: 'Both peers are ready. Sender DART routes C1 and Receiver DART restores it for the Reader.',
        path: 'routed', sample: 'C1', tx: 'Running', wire: 'DART route', rx: 'Peer ready',
      },
      {
        title: 'Sender DART stops. Its lease is still live.',
        detail: 'The stopped sender can no longer renew its kernel lease. The kernel waits for the current lease to expire.',
        path: 'stalled', tx: 'Process stopped', wire: 'Lease still live', rx: 'Peer running',
      },
      {
        title: 'The lease expires. C2 takes native DDS.',
        detail: 'The kernel closes capture. The next sample travels directly from the same Writer to the same Reader over native DDS.',
        path: 'native', sample: 'C2', tx: 'Lease expired', wire: 'Capture closed', rx: 'Bypassed',
      },
      {
        title: 'DART restarts. C3 still takes native DDS.',
        detail: 'The sender starts a fresh activation. While it waits for peer readiness, new samples continue on the native path.',
        path: 'native', sample: 'C3', tx: 'Restarting', wire: 'Awaiting peer', rx: 'Preparing route',
      },
      {
        title: 'The peer is ready. C4 goes through DART again.',
        detail: 'With the peer ready and capture enabled again, the next sample travels through both DART peers to the same Reader.',
        path: 'routed', sample: 'C4', tx: 'Active again', wire: 'Route restored', rx: 'Peer ready',
      },
    ],
  };
  const scenes = [
    {
      writers: arrivalOrder,
      frames: [
        {
          title: 'Logs arrives first and waits.',
          detail: 'The Logs socket has no writer with a declared DEADLINE. Its ordering key is ∞, so it follows every queued socket head with a finite key.',
          path: 'waiting', published: ['L'], queue: ['L'], arrivals: ['L'],
          tx: 'Send blocked', rx: 'Waiting',
        },
        {
          title: 'State and Control join while the sender waits.',
          detail: 'State arrives at 4 ms and Control at 8 ms. The three socket heads stay queued until a send opportunity opens.',
          path: 'waiting', published: arrivalOrder, queue: arrivalOrder, arrivals: ['S', 'C'],
          tx: 'Send blocked', rx: 'Waiting',
        },
        {
          title: 'Control arrives last and is due first.',
          detail: 'DART compares the first datagram in each ready socket. Control has the earliest key (8 + 15 = 23 ms), followed by State (4 + 50 = 54 ms). Logs has no declared DEADLINE.',
          path: 'routed', published: arrivalOrder, queue: deadlineOrder, ranked: true,
          tx: 'Ready to send', rx: 'Waiting',
        },
        {
          title: 'DART sends Control, then State, then Logs.',
          detail: 'Control entered the queue last and goes out first in this example. Receiver DART restores each datagram and passes the original to the DDS Reader.',
          path: 'routed', published: arrivalOrder, receipts: deadlineOrder, departures: deadlineOrder,
          ranked: true, tx: 'Send by deadline', wire: 'DART path', rx: 'Restore originals',
        },
      ],
    },
    {
      writers: bundle,
      frames: [
        {
          title: 'Two Writers have datagrams waiting.',
          detail: 'C1 and C2 come from different Writers. They can share a UDP bundle because they are queued for the same peer and deadline class.',
          path: 'waiting', published: bundle, queue: bundle, arrivals: bundle,
        },
        {
          title: 'One UDP bundle crosses the link.',
          detail: 'Both records fit in one UDP bundle. The sender uses one transmission for the two datagrams, leaving the next send opportunity free.',
          path: 'routed', published: bundle, queue: [], envelope: true,
          tx: 'Bundle ready records', wire: 'One UDP bundle', rx: 'Bundle received',
        },
        {
          title: 'The Reader gets the two originals.',
          detail: 'Receiver DART validates the bundle, then restores C1 and C2 as separate datagrams for the DDS Reader.',
          path: 'routed', published: bundle, unpack: true, receipts: bundle,
          tx: 'Bundle sent', wire: 'One UDP bundle', rx: 'Validate and unpack',
        },
      ],
    },
    failureScene,
  ];

  const routeLabels = {
    waiting: 'Waiting for a send opportunity',
    routed: 'DART path open',
    stalled: 'Sender stopped · waiting for lease expiry',
    native: 'Native DDS path open',
  };
  let stage = 0;
  let step = 0;
  let generation = 0;
  let playback = 0;
  let playState = 'idle';
  const motions = new Set();

  function chip(label) {
    const token = document.createElement('i');
    token.textContent = label;
    return token;
  }

  function writerRows(writers, published) {
    field('writers').replaceChildren(...writers.map(label => {
      const row = document.createElement('li');
      row.append(document.createTextNode(packets[label].writer));
      if (published.includes(label)) row.append(chip(label));
      return row;
    }));
  }

  function highlightOrderSample(label) {
    const waiting = tour.dataset.path === 'waiting';
    if (!waiting) {
      const track = board.querySelector('.order-links path[data-sample="' + label + '"]');
      orderTrace.setAttribute('d', track.getAttribute('d'));
    }
    for (const row of orderRows) {
      if (row.dataset.sample === label && !(waiting && row.closest('.order-ranks'))) row.setAttribute('aria-current', 'true');
      else row.removeAttribute('aria-current');
    }
  }

  function showQueue(items, ranked = false) {
    const list = field('queues');
    list.toggleAttribute('data-ranked', ranked);
    list.replaceChildren(...items.map(label => {
      const row = document.createElement('li');
      row.dataset.sample = label;
      const {socket, due: key} = packets[label];
      const keyLabel = Number.isFinite(key) ? 'due ' + key + ' ms' : 'undeclared (∞)';
      row.setAttribute('aria-label', socket + ', ' + keyLabel);
      const identity = document.createElement('span');
      identity.textContent = socket;
      const due = document.createElement('span');
      const deadline = document.createElement('span');
      deadline.className = 'queue-deadline';
      deadline.textContent = ' ' + keyLabel;
      due.append(chip(label), deadline);
      row.append(identity, due);
      return row;
    }));
    if (stage === 0) {
      for (const row of board.querySelectorAll('.order-arrivals li')) {
        row.toggleAttribute('data-arrived', step >= 2 || items.includes(row.dataset.sample));
      }
    }
  }

  function showEnvelope(visible) {
    field('envelope').replaceChildren(...(visible ? [chip('C1 + C2')] : []));
  }

  function showReceipts(labels) {
    const waiting = stage === 0 ? 'Waiting' : 'Waiting for samples';
    const received = stage === 0 ? 'Received' : 'Original samples received';
    field('reader-role').textContent = labels.length ? received : waiting;
    field('receipts').replaceChildren(...labels.map(chip));
  }

  function showPath(path, overrides = {}) {
    tour.dataset.path = path;
    field('route-label').textContent = routeLabels[path];
    field('tx-role').textContent = overrides.tx || 'Waiting for a send opportunity';
    field('wire-role').textContent = overrides.wire || 'Send blocked';
    field('rx-role').textContent = overrides.rx || 'Waiting for traffic';
  }

  function clearMotion() {
    generation++;
    for (const animation of motions) animation.cancel();
    motions.clear();
  }

  async function trackMotion(animation) {
    motions.add(animation);
    if (playState === 'paused') animation.pause();
    try {
      await animation.finished;
      return true;
    } catch {
      return false;
    } finally {
      motions.delete(animation);
    }
  }

  // A hold uses the same playback clock as a packet, including pause and cancellation.
  const wait = duration => trackMotion(board.animate([], duration));

  async function move(current, label, path, duration, lane = 'dart') {
    if (generation !== current) return false;
    const token = chip(label);
    token.className = 'scene-packet ' + lane;
    token.setAttribute('aria-hidden', 'true');
    board.append(token);
    const anchors = path.map(name => {
      let anchor = nodes[name];
      if (stage === 0 && name === 'writer') {
        anchor = board.querySelector('.order-arrivals [data-sample="' + label + '"] strong');
      } else if (scenes[stage] !== failureScene) {
        anchor = anchor.querySelector('strong') || anchor;
      }
      return anchor;
    });
    function positions() {
      const bounds = board.getBoundingClientRect();
      return anchors.map(anchor => {
        const rect = anchor.getBoundingClientRect();
        const x = rect.left + rect.width / 2 - bounds.left;
        const y = rect.top + rect.height / 2 - bounds.top;
        return {transform: 'translate(' + x + 'px, ' + y + 'px) translate(-50%, -50%)'};
      });
    }
    const animation = token.animate(positions(), {duration: duration * 2, fill: 'both', easing: 'linear'});
    const reflow = new ResizeObserver(() => animation.effect.setKeyframes(positions()));
    reflow.observe(board);
    for (const anchor of anchors) reflow.observe(anchor);
    try {
      return await trackMotion(animation) && generation === current;
    } finally {
      reflow.disconnect();
      token.remove();
    }
  }

  async function animate(frame, current) {
    if (stage === 0 && frame.ranked && !frame.departures) {
      const trace = orderTrace.animate(
        [{strokeDasharray: '1', strokeDashoffset: 1}, {strokeDasharray: '1', strokeDashoffset: 0}],
        {duration: 1000, easing: 'ease-in-out'},
      );
      await trackMotion(trace);
    } else if (frame.arrivals) {
      const queued = frame.queue.filter(label => !frame.arrivals.includes(label));
      for (const label of frame.arrivals) {
        if (stage === 0) highlightOrderSample(label);
        if (!await move(current, label, ['writer', 'dart-tx'], 435)) return;
        queued.push(label);
        showQueue(queued);
      }
    } else if (frame.departures) {
      const received = [];
      for (const [index, label] of frame.departures.entries()) {
        highlightOrderSample(label);
        showQueue(frame.departures.slice(index + 1));
        if (!await move(current, label, ['dart-tx', 'dart-lane', 'dart-rx', 'reader'], 710)) return;
        received.push(label);
        showReceipts(received);
      }
    } else if (frame.envelope) {
      await wait(400);
      if (generation !== current) return;
      showQueue([]);
      if (!await move(current, 'C1 + C2', ['dart-tx', 'dart-lane', 'dart-rx'], 1100, 'envelope')) return;
      showEnvelope(true);
    } else if (frame.unpack) {
      await wait(275);
      if (generation !== current) return;
      showEnvelope(false);
      const received = [];
      for (const label of frame.receipts) {
        if (!await move(current, label, ['dart-rx', 'reader'], 475)) return;
        received.push(label);
        showReceipts(received);
      }
    }
  }

  async function renderFailure(scene, part, moving, current) {
    const frame = scene.frames[part];
    const row = document.createElement('li');
    row.append(scene.writer);
    if (frame.sample) row.append(chip(frame.sample));
    field('writers').replaceChildren(row);
    showQueue([]);
    showEnvelope(false);

    // Rebuild the Reader's history at the chosen step, including after replay or a backward seek.
    const history = scene.frames.slice(0, part).filter(item => item.sample);
    function drawHistory(records) {
      field('reader-role').textContent = records.length ? 'Received via' : 'Waiting for samples';
      field('receipts').replaceChildren(...records.map(({sample, path}) => {
        const token = chip(sample + ' · ' + (path === 'native' ? 'Native' : 'DART'));
        token.dataset.path = path;
        return token;
      }));
    }
    drawHistory(history);
    if (!frame.sample) return;
    if (!moving) {
      drawHistory([...history, frame]);
      return;
    }
    const native = frame.path === 'native';
    const route = native ? ['writer', 'native-lane', 'reader'] : ['writer', 'dart-tx', 'dart-lane', 'dart-rx', 'reader'];
    if (await move(current, frame.sample, route, native ? 1100 : 1450, native ? 'native' : 'dart')) {
      drawHistory([...history, frame]);
    }
  }

  function render(scenario, part, motion = true) {
    clearMotion();
    stage = scenario;
    step = part;
    const scene = scenes[stage];
    const frame = scene.frames[step];
    const moving = motion && !reduced.matches;
    tour.dataset.stage = String(stage);
    tour.dataset.part = String(step);
    tabs.forEach((tab, index) => {
      const selected = index === stage;
      tab.setAttribute('aria-pressed', String(selected));
      document.getElementById(tab.getAttribute('aria-describedby')).hidden = !selected;
    });

    const count = field('step-count');
    count.textContent = 'Step ' + (step + 1) + ' of ' + scene.frames.length;
    count.hidden = previous.hidden = next.hidden = scene.frames.length === 1;
    previous.disabled = step === 0;
    next.disabled = step === scene.frames.length - 1;
    field('step-title').textContent = frame.title;
    field('step-detail').textContent = frame.detail;
    showPath(frame.path, frame);
    field('writer-heading').textContent = scene === failureScene ? 'DDS Writer' : 'DDS Writers';
    if (scene === failureScene) return renderFailure(scene, part, moving, generation);
    if (stage === 0) {
      field('order-heading').textContent = frame.arrivals ? 'Predicted order' : 'DART send order';
      const restingSample = frame.arrivals?.at(-1) ?? frame.departures?.at(-1) ?? deadlineOrder[0];
      if (!moving || frame.ranked && !frame.departures) highlightOrderSample(restingSample);
    }
    writerRows(scene.writers, frame.published);
    let queued = frame.queue || [];
    if (moving && frame.arrivals) queued = queued.filter(label => !frame.arrivals.includes(label));
    if (moving && frame.departures) queued = frame.departures;
    if (moving && frame.envelope) queued = bundle;
    showQueue(queued, frame.ranked);
    showEnvelope(moving ? frame.unpack : frame.envelope);
    showReceipts(moving ? [] : frame.receipts || []);
    return moving ? animate(frame, generation) : Promise.resolve();
  }

  function setPlayState(state, scenario = stage) {
    playState = state;
    const verb = {idle: 'Play', playing: 'Pause', paused: 'Resume'}[state];
    play.textContent = verb + ' ' + tabs[scenario].textContent;
    play.setAttribute('aria-pressed', String(state === 'playing'));
  }

  function go(scenario, part) {
    playScene(scenario, part, false);
  }

  for (const [index, tab] of tabs.entries()) {
    tab.disabled = false;
    tab.addEventListener('click', () => playScene(index, 0));
  }
  navigation.hidden = false;
  previous.addEventListener('click', () => go(stage, step - 1));
  next.addEventListener('click', () => go(stage, step + 1));
  replay.addEventListener('click', () => go(stage, step));

  function pause() {
    if (playState !== 'playing') return;
    setPlayState('paused');
    for (const animation of motions) animation.pause();
  }

  async function playScene(scenario, start, advance = true) {
    const run = ++playback;
    setPlayState('playing', scenario);
    const frames = scenes[scenario].frames;
    const end = advance ? frames.length : start + 1;
    for (let part = start; part < end; part++) {
      await render(scenario, part);
      if (run !== playback) return;
      if (part + 1 < end) await wait(1250);
      if (run !== playback) return;
    }
    setPlayState('idle');
  }

  play.disabled = false;
  play.addEventListener('click', () => {
    if (playState === 'playing') return pause();
    if (playState === 'paused') {
      setPlayState('playing');
      for (const animation of motions) animation.play();
      return;
    }
    playScene(stage, step === scenes[stage].frames.length - 1 ? 0 : step);
  });
  document.querySelector('[data-watch-order]').addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    playScene(0, 0);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    playback++;
    setPlayState('idle');
    render(stage, step, false);
  });
  render(0, 0, false);

  const copy = async (text) => {
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Local files can use the selection-based fallback below.
      }
    }
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.className = 'clipboard-fallback';
    document.body.append(field);
    field.select();
    try {
      return document.execCommand('copy');
    } finally {
      field.remove();
    }
  };
  for (const button of document.querySelectorAll('[data-copy-command]')) {
    button.addEventListener('click', async () => {
      const command = document.getElementById(button.dataset.copyCommand);
      const copied = await copy(command.textContent.trim()).catch(() => false);
      button.textContent = copied ? 'Copied' : 'Select text';
      document.querySelector('#announce').textContent = copied ? 'Command copied.' : 'Select the command and copy it.';
      button.focus();
    });
  }
})();
