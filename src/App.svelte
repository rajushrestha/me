<script lang="ts">
  import { onMount } from 'svelte';
  import { landmarks, profile, skillGroups, skills, type SkillGroup } from './content';
  import type { Game, Tick } from './game/game';

  const STORE = 'valley-progress-v1';
  const MAP_RANGE = 106;

  let canvas: HTMLCanvasElement;
  let mini = $state<HTMLCanvasElement>();
  let game: Game | undefined;

  let phase = $state<'intro' | 'play' | 'read'>('intro');
  let ready = $state(false);
  let failed = $state(false);
  let touch = $state(false);
  let nearId = $state<string | null>(null);
  let openId = $state<string | null>(null);
  let drawer = $state<null | 'map' | 'skills'>(null);
  let visited = $state<string[]>([]);
  let collected = $state<string[]>([]);
  let toasts = $state<{ id: number; title: string; text: string; color: string }[]>([]);
  let knob = $state({ x: 0, y: 0 });
  let moved = $state(false);

  const near = $derived(landmarks.find((l) => l.id === nearId));
  const open = $derived(landmarks.find((l) => l.id === openId));
  const done = $derived(visited.length === landmarks.length && collected.length === skills.length);
  const groups = Object.keys(skillGroups) as SkillGroup[];

  let toastId = 0;
  function toast(title: string, text: string, color: string) {
    const id = ++toastId;
    toasts.push({ id, title, text, color });
    setTimeout(() => (toasts = toasts.filter((t) => t.id !== id)), 3800);
  }

  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ visited, collected }));
    } catch {
      /* progress simply will not persist */
    }
  }

  function celebrate() {
    if (done) toast('Valley explored', 'Every place visited, every skill found.', '#f5c542');
  }

  function enter(id: string) {
    openId = id;
    drawer = null;
    game?.focus(id);
    game?.setPaused(true);
    if (!visited.includes(id)) {
      visited.push(id);
      game?.markVisited(id);
      save();
      celebrate();
    }
  }

  function closePanel() {
    openId = null;
    game?.focus(null);
    game?.setPaused(false);
  }

  function travel(id: string) {
    drawer = null;
    closePanel();
    game?.teleport(id);
  }

  function begin() {
    phase = 'play';
    game?.start();
  }

  function reset() {
    try {
      localStorage.removeItem(STORE);
    } catch {
      /* nothing stored */
    }
    location.reload();
  }

  function onKey(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (phase === 'intro') {
      if (e.code === 'Enter' && ready && !(e.target instanceof HTMLButtonElement)) begin();
      return;
    }
    if (phase !== 'play') return;
    if (e.code === 'Escape') {
      if (openId) closePanel();
      else drawer = null;
    } else if (e.code === 'KeyE' || e.code === 'Enter') {
      if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) return;
      if (openId) closePanel();
      else if (nearId) enter(nearId);
    } else if (e.code === 'KeyM') {
      drawer = drawer === 'map' ? null : 'map';
    } else if (e.code === 'KeyK') {
      drawer = drawer === 'skills' ? null : 'skills';
    } else if (e.code in { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1 } || e.code.startsWith('Arrow')) {
      moved = true;
    }
  }

  /* touch joystick */
  function stick(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    if (e.type === 'pointerdown') el.setPointerCapture(e.pointerId);
    if (!el.hasPointerCapture(e.pointerId)) return;
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      knob = { x: 0, y: 0 };
      game?.setStick(0, 0);
      return;
    }
    const r = el.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    knob = { x, y };
    moved = true;
    game?.setStick(x, y);
  }

  /* minimap, drawn straight to canvas so it never touches Svelte's reactivity */
  let orbSpots: { id: string; x: number; z: number }[] = [];
  function drawMap(s: Tick) {
    const ctx = mini?.getContext('2d');
    if (!mini || !ctx) return;
    const size = mini.width;
    const c = size / 2;
    const k = (c - 6) / MAP_RANGE;
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, c - 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(23,21,50,0.78)';
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = 'rgba(246,236,217,0.28)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, 48 * k, 0, Math.PI * 2);
    for (const l of landmarks) {
      ctx.moveTo(c, c);
      ctx.lineTo(c + l.pos[0] * k, c + l.pos[1] * k);
    }
    ctx.stroke();
    for (const o of orbSpots) {
      if (collected.includes(o.id)) continue;
      ctx.fillStyle = 'rgba(127,224,208,0.9)';
      ctx.fillRect(c + o.x * k - 2, c + o.z * k - 2, 4, 4);
    }
    for (const l of landmarks) {
      const seen = visited.includes(l.id);
      ctx.beginPath();
      ctx.arc(c + l.pos[0] * k, c + l.pos[1] * k, 6, 0, Math.PI * 2);
      ctx.fillStyle = seen ? l.color : 'rgba(23,21,50,1)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = l.color;
      ctx.stroke();
    }
    ctx.translate(c + s.x * k, c + s.z * k);
    ctx.rotate(-s.yaw);
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.lineTo(7, -8);
    ctx.lineTo(0, -4);
    ctx.lineTo(-7, -8);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(c, c, c - 2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(246,236,217,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  onMount(() => {
    touch = matchMedia('(pointer: coarse)').matches;
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      visited = (saved.visited ?? []).filter((id: string) => landmarks.some((l) => l.id === id));
      collected = (saved.collected ?? []).filter((id: string) => skills.some((s) => s.id === id));
    } catch {
      /* start fresh */
    }

    let dead = false;
    (async () => {
      try {
        const fonts = document.fonts.load('700 54px "Bricolage Grotesque"');
        const [{ Game }] = await Promise.all([
          import('./game/game'),
          Promise.race([fonts, new Promise((r) => setTimeout(r, 1500))]),
        ]);
        if (dead) return;
        game = new Game(
          canvas,
          {
            onNear: (id) => (nearId = id),
            onCollect: (id) => {
              const skill = skills.find((s) => s.id === id);
              if (!skill || collected.includes(id)) return;
              collected.push(id);
              save();
              toast(skill.name, skill.note, skillGroups[skill.group].color);
              celebrate();
            },
            onArrive: (id) => enter(id),
            onTick: drawMap,
          },
          {
            collected: [...collected],
            visited: [...visited],
            lowPower: touch || (navigator.hardwareConcurrency ?? 8) <= 4,
          },
        );
        orbSpots = game.orbPositions;
        ready = true;
      } catch (err) {
        console.error(err);
        failed = true;
        phase = 'read';
      }
    })();
    return () => {
      dead = true;
      game?.dispose();
    };
  });
</script>

<svelte:window onkeydown={onKey} />

<canvas bind:this={canvas} class="stage" class:hidden={phase === 'read'} aria-hidden="true"></canvas>

{#if phase === 'intro'}
  <section class="intro">
    <div class="intro-copy">
      <p class="eyebrow">Kathmandu valley · a portfolio you can ride through</p>
      <h1>{profile.name}</h1>
      <p class="lede">{profile.tagline}</p>
      <div class="intro-actions">
        <button class="cta" onclick={begin} disabled={!ready}>
          {ready ? 'Ride into the valley' : 'Building the valley…'}
          <span aria-hidden="true">→</span>
        </button>
        <button class="ghost" onclick={() => (phase = 'read')}>Just read it</button>
      </div>
      <ul class="keys">
        {#if touch}
          <li><kbd>Drag</kbd> to move the map</li>
          <li><kbd>Two fingers</kbd> zoom, turn and tilt</li>
          <li><kbd>Tap</kbd> a place to ride there</li>
        {:else}
          <li><kbd>W A S D</kbd> ride</li>
          <li><kbd>Shift</kbd> boost</li>
          <li><kbd>E</kbd> enter</li>
          <li><kbd>Drag</kbd> move the map</li>
          <li><kbd>Right-drag</kbd> turn and tilt</li>
          <li><kbd>Scroll</kbd> zoom</li>
          <li><kbd>Click</kbd> ride there</li>
        {/if}
      </ul>
    </div>
  </section>
{/if}

{#if phase === 'play'}
  <header class="hud-top">
    <div class="brand">
      <strong>{profile.name}</strong>
      <span>{profile.location}</span>
    </div>
    <nav>
      <button class="chip" class:on={drawer === 'map'} onclick={() => (drawer = drawer === 'map' ? null : 'map')}>
        Places <b>{visited.length}/{landmarks.length}</b>
      </button>
      <button class="chip" class:on={drawer === 'skills'} onclick={() => (drawer = drawer === 'skills' ? null : 'skills')}>
        Skills <b>{collected.length}/{skills.length}</b>
      </button>
      <button class="chip plain" onclick={() => (phase = 'read')}>Read</button>
    </nav>
  </header>

  {#if drawer}
    <aside class="drawer">
      {#if drawer === 'map'}
        <h2>Places</h2>
        <p class="hint">Pick one to jump straight there.</p>
        <ul class="places">
          {#each landmarks as l (l.id)}
            <li>
              <button onclick={() => travel(l.id)}>
                <i style:background={visited.includes(l.id) ? l.color : 'transparent'} style:border-color={l.color}></i>
                <span>{l.name}{#if l.badge}<em class="badge">{l.badge}</em>{/if}<small>{l.kicker}</small></span>
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <h2>Skills</h2>
        <p class="hint">Glowing gems around the valley. Ride through one to pick it up.</p>
        {#each groups as g (g)}
          <h3 style:color={skillGroups[g].color}>{skillGroups[g].name}</h3>
          <ul class="skill-list">
            {#each skills.filter((s) => s.group === g) as s (s.id)}
              <li class:locked={!collected.includes(s.id)}>
                <span>{collected.includes(s.id) ? s.name : '? ? ?'}</span>
                {#if collected.includes(s.id)}<small>{s.note}</small>{/if}
              </li>
            {/each}
          </ul>
        {/each}
        <button class="reset" onclick={reset}>Reset progress</button>
      {/if}
    </aside>
  {/if}

  {#if open}
    {#key open.id}
      <article class="panel" style:--accent={open.color}>
        <button class="close" onclick={closePanel} aria-label="Close">
          <span aria-hidden="true">×</span>
        </button>
        <p class="eyebrow">{open.kicker}</p>
        <h2>{open.title}{#if open.badge}<em class="badge">{open.badge}</em>{/if}</h2>
        <p class="blurb">{open.blurb}</p>
        {#if open.items}
          <ul class="items">
            {#each open.items as it (it.name)}
              <li>
                {#if it.url}
                  <a href={it.url} target="_blank" rel="noopener">{it.name} ↗</a>
                {:else}
                  <strong>{it.name}</strong>
                {/if}
                <span>{it.text}</span>
              </li>
            {/each}
          </ul>
        {/if}
        {#if open.points}
          <ul class="points">
            {#each open.points as p (p)}<li>{p}</li>{/each}
          </ul>
        {/if}
        {#if open.stack}
          <ul class="stack">
            {#each open.stack as s (s)}<li>{s}</li>{/each}
          </ul>
        {/if}
        <div class="panel-foot">
          {#each open.links ?? [] as link (link.url)}
            <a class="cta small" href={link.url} target="_blank" rel="noopener">{link.label} <span aria-hidden="true">↗</span></a>
          {/each}
          {#if open.id === 'home' && profile.email}
            <a class="cta small" href={`mailto:${profile.email}`}>Email me</a>
          {/if}
          <button class="ghost" onclick={closePanel}>Keep riding{touch ? '' : ' (E)'}</button>
        </div>
      </article>
    {/key}
  {:else if near}
    <button class="prompt" class:raised={touch} onclick={() => enter(near.id)} style:--accent={near.color}>
      {#if !touch}<kbd>E</kbd>{/if}
      <span>{visited.includes(near.id) ? 'Revisit' : 'Enter'} <b>{near.name}</b></span>
    </button>
  {:else if !moved && !drawer}
    <p class="nudge" class:raised={touch}>
      {touch ? 'Drag the map to look around. Tap a place to ride there.' : 'Drag the map to look around. Click a place to ride there, or hold W A S D.'}
    </p>
  {/if}

  <button class="mini" class:dim={!!open} onclick={() => game?.recenter()} aria-label="Centre the view on the scooter" title="Centre on the scooter">
    <canvas bind:this={mini} width="264" height="264"></canvas>
  </button>

  {#if touch && !open}
    <div
      class="stick"
      role="presentation"
      onpointerdown={stick}
      onpointermove={stick}
      onpointerup={stick}
      onpointercancel={stick}
    >
      <i style:transform={`translate(${knob.x * 34}px, ${knob.y * 34}px)`}></i>
    </div>
  {/if}

  {#if !open}
    <button
      class="fm"
      onclick={() => {
        drawer = null;
        moved = true;
        game?.rideTo('podcast');
      }}
      aria-label="Ride to the podcast studio"
      title="Ride to the podcast studio"
    >
      <span class="fm-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
      <span class="fm-text"><b>FM</b><small>Podcast · on air</small></span>
    </button>
  {/if}

  <div class="toasts" aria-live="polite">
    {#each toasts as t (t.id)}
      <div class="toast" style:--accent={t.color}>
        <strong>{t.title}</strong>
        <span>{t.text}</span>
      </div>
    {/each}
  </div>
{/if}

{#if phase === 'read'}
  <main class="read">
    <div class="read-inner">
      <p class="eyebrow">{profile.location}</p>
      <h1>{profile.name}</h1>
      <p class="lede">{profile.tagline}</p>
      {#if failed}
        <p class="hint">The 3D valley could not start in this browser, so here is everything on one page.</p>
      {:else}
        <button class="cta" onclick={() => (ready ? begin() : (phase = 'intro'))}>
          Explore it in 3D <span aria-hidden="true">→</span>
        </button>
      {/if}

      {#each landmarks as l (l.id)}
        <section style:--accent={l.color}>
          <p class="eyebrow">{l.kicker}</p>
          <h2>{l.title}{#if l.badge}<em class="badge">{l.badge}</em>{/if}</h2>
          <p class="blurb">{l.blurb}</p>
          {#if l.items}
            <ul class="items">
              {#each l.items as it (it.name)}
                <li>
                  {#if it.url}<a href={it.url} target="_blank" rel="noopener">{it.name} ↗</a>{:else}<strong>{it.name}</strong>{/if}
                  <span>{it.text}</span>
                </li>
              {/each}
            </ul>
          {/if}
          {#if l.points}
            <ul class="points">
              {#each l.points as p (p)}<li>{p}</li>{/each}
            </ul>
          {/if}
          {#if l.stack}
            <ul class="stack">
              {#each l.stack as s (s)}<li>{s}</li>{/each}
            </ul>
          {/if}
          {#if l.links}
            <div class="panel-foot">
              {#each l.links as link (link.url)}
                <a class="cta small" href={link.url} target="_blank" rel="noopener">{link.label} <span aria-hidden="true">↗</span></a>
              {/each}
            </div>
          {/if}
        </section>
      {/each}

      <section style:--accent="#7fe0d0">
        <p class="eyebrow">Toolbox</p>
        <h2>Skills</h2>
        {#each groups as g (g)}
          <h3 style:color={skillGroups[g].color}>{skillGroups[g].name}</h3>
          <ul class="skill-list">
            {#each skills.filter((s) => s.group === g) as s (s.id)}
              <li><span>{s.name}</span><small>{s.note}</small></li>
            {/each}
          </ul>
        {/each}
      </section>
    </div>
  </main>
{/if}

<style>
  .stage {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
  }
  .stage.hidden {
    visibility: hidden;
  }

  .eyebrow {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--cream-dim);
  }

  kbd {
    font-family: var(--mono);
    font-size: 12px;
    padding: 3px 7px;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: rgba(246, 236, 217, 0.1);
    color: var(--cream);
    white-space: nowrap;
  }

  .cta {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 14px 22px;
    border-radius: 999px;
    background: var(--vermilion);
    color: #fff;
    font-weight: 600;
    font-size: 17px;
    text-decoration: none;
    transition: transform 0.2s var(--ease), background 0.2s;
  }
  .cta:hover:not(:disabled) {
    transform: translateY(-2px);
    background: #f05537;
  }
  .cta:disabled {
    background: rgba(246, 236, 217, 0.16);
    color: var(--cream-dim);
    cursor: progress;
  }
  .cta.small {
    padding: 9px 16px;
    font-size: 15px;
  }
  .ghost {
    padding: 10px 14px;
    border-radius: 999px;
    color: var(--cream-dim);
    font-size: 15px;
    transition: color 0.2s;
  }
  .ghost:hover {
    color: var(--cream);
  }

  /* ---------- title screen ---------- */
  .intro {
    position: fixed;
    inset: 0;
    display: flex;
    align-items: flex-end;
    padding: clamp(20px, 5vw, 64px);
    background: linear-gradient(to top, rgba(23, 21, 50, 0.88), rgba(23, 21, 50, 0.2) 55%, transparent);
  }
  .intro-copy {
    max-width: 720px;
    animation: rise 0.9s var(--ease) both;
  }
  .intro h1,
  .read h1 {
    font-size: clamp(52px, 10.5vw, 132px);
    font-weight: 800;
    line-height: 0.92;
    letter-spacing: -0.035em;
    margin: 14px 0 20px;
    text-wrap: balance;
  }
  .lede {
    font-size: clamp(18px, 2.1vw, 23px);
    line-height: 1.4;
    max-width: 30em;
    color: var(--cream);
    text-wrap: pretty;
  }
  .intro-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin: 28px 0 24px;
  }
  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    font-size: 14px;
    color: var(--cream-dim);
  }
  .keys kbd {
    margin-right: 6px;
  }

  /* ---------- HUD ---------- */
  .hud-top {
    position: fixed;
    inset: 0 0 auto 0;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    padding: 16px;
    padding-top: max(16px, env(safe-area-inset-top));
    pointer-events: none;
    animation: fade 0.6s both;
  }
  .hud-top > * {
    pointer-events: auto;
  }
  .brand {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
    text-shadow: 0 1px 12px rgba(23, 21, 50, 0.6);
  }
  .brand strong {
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .brand span {
    font-family: var(--mono);
    font-size: 11px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--cream);
    opacity: 0.8;
  }
  nav {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }
  .chip {
    padding: 8px 14px;
    border-radius: 999px;
    background: var(--ink-soft);
    border: 1px solid var(--line);
    backdrop-filter: blur(10px);
    font-size: 14px;
    transition: border-color 0.2s, background 0.2s;
  }
  .chip b {
    font-family: var(--mono);
    font-weight: 500;
    margin-left: 4px;
    color: var(--marigold);
  }
  .chip:hover,
  .chip.on {
    border-color: rgba(246, 236, 217, 0.5);
  }
  .chip.on {
    background: var(--ink);
  }

  .drawer,
  .panel {
    position: fixed;
    background: rgba(23, 21, 50, 0.93);
    border: 1px solid var(--line);
    backdrop-filter: blur(14px);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .drawer {
    top: 64px;
    right: 16px;
    width: min(340px, calc(100vw - 32px));
    max-height: calc(100dvh - 84px);
    padding: 20px;
    border-radius: 18px;
    animation: drop 0.3s var(--ease) both;
    z-index: 3;
  }
  .drawer h2 {
    font-size: 24px;
    font-weight: 800;
    letter-spacing: -0.02em;
  }
  .hint {
    font-size: 14px;
    color: var(--cream-dim);
    margin: 2px 0 14px;
  }
  .places button {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 9px 8px;
    border-radius: 10px;
    text-align: left;
    transition: background 0.15s;
  }
  .places button:hover {
    background: rgba(246, 236, 217, 0.08);
  }
  .places i {
    flex: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid;
  }
  .places span {
    font-weight: 600;
    line-height: 1.25;
  }
  .places small {
    display: block;
    font-weight: 400;
    font-size: 13px;
    color: var(--cream-dim);
  }
  h3 {
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin: 18px 0 6px;
  }
  .skill-list li {
    padding: 6px 0;
    border-top: 1px solid var(--line);
    line-height: 1.3;
  }
  .skill-list span {
    font-weight: 600;
  }
  .skill-list small {
    display: block;
    font-size: 13px;
    color: var(--cream-dim);
  }
  .skill-list .locked span {
    font-family: var(--mono);
    font-weight: 400;
    color: rgba(246, 236, 217, 0.3);
  }
  .reset {
    margin-top: 18px;
    font-size: 13px;
    color: var(--cream-dim);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  /* ---------- landmark panel ---------- */
  .panel {
    top: 16px;
    right: 16px;
    bottom: 16px;
    width: min(440px, calc(100vw - 32px));
    padding: 30px 28px 24px;
    border-radius: 22px;
    border-top: 4px solid var(--accent);
    animation: slide 0.45s var(--ease) both;
    z-index: 4;
  }
  .panel h2,
  .read h2 {
    font-size: clamp(34px, 4.4vw, 46px);
    font-weight: 800;
    line-height: 1;
    letter-spacing: -0.03em;
    margin: 10px 0 16px;
    text-wrap: balance;
  }
  .panel .eyebrow,
  .read section .eyebrow {
    color: var(--accent);
    padding-right: 36px;
  }
  .badge {
    display: inline-block;
    vertical-align: middle;
    margin-left: 10px;
    padding: 4px 9px;
    border-radius: 999px;
    border: 1px solid var(--accent, var(--marigold));
    color: var(--accent, var(--marigold));
    font-family: var(--mono);
    font-size: 11px;
    font-style: normal;
    font-weight: 500;
    letter-spacing: 0.08em;
    line-height: 1.2;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .blurb {
    font-size: 17px;
    line-height: 1.5;
    text-wrap: pretty;
  }
  .close {
    position: absolute;
    top: 14px;
    right: 14px;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: 1px solid var(--line);
    font-size: 22px;
    line-height: 1;
    transition: background 0.2s;
  }
  .close:hover {
    background: rgba(246, 236, 217, 0.12);
  }
  .points,
  .items {
    margin-top: 20px;
  }
  .points li {
    position: relative;
    padding: 9px 0 9px 22px;
    border-top: 1px solid var(--line);
    font-size: 15.5px;
    line-height: 1.4;
  }
  .points li::before {
    content: '';
    position: absolute;
    left: 2px;
    top: 16px;
    width: 8px;
    height: 8px;
    background: var(--accent);
    transform: rotate(45deg);
  }
  .items li {
    display: grid;
    gap: 1px;
    padding: 10px 0;
    border-top: 1px solid var(--line);
    font-size: 15px;
    line-height: 1.4;
  }
  .items strong,
  .items a {
    font-size: 16.5px;
    font-weight: 600;
  }
  .items a {
    color: var(--accent);
    text-underline-offset: 3px;
  }
  .items span {
    color: var(--cream-dim);
  }
  .stack {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 20px;
  }
  .stack li {
    font-family: var(--mono);
    font-size: 12px;
    padding: 4px 9px;
    border-radius: 6px;
    border: 1px solid var(--line);
    color: var(--cream-dim);
  }
  .panel-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 26px;
  }

  /* ---------- prompt, nudge, minimap, stick, toasts ---------- */
  .prompt,
  .nudge {
    position: fixed;
    left: 50%;
    bottom: max(30px, env(safe-area-inset-bottom));
    transform: translateX(-50%);
    white-space: nowrap;
  }
  .raised {
    bottom: 178px;
  }
  .prompt {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 20px 12px 12px;
    border-radius: 999px;
    background: var(--ink);
    border: 2px solid var(--accent);
    font-size: 17px;
    box-shadow: 0 10px 40px rgba(23, 21, 50, 0.5);
    animation: pop 0.35s var(--ease) both;
  }
  .prompt.raised {
    padding-left: 20px;
  }
  .prompt kbd {
    font-size: 14px;
    padding: 5px 10px;
    background: var(--accent);
    border-color: transparent;
    color: var(--ink);
    font-weight: 500;
  }
  .nudge {
    padding: 9px 16px;
    border-radius: 999px;
    background: var(--ink-soft);
    font-size: 14px;
    color: var(--cream);
    max-width: calc(100vw - 32px);
    white-space: normal;
    text-align: center;
    animation: fade 0.8s 0.6s both;
  }
  .mini {
    position: fixed;
    right: 16px;
    bottom: max(16px, env(safe-area-inset-bottom));
    width: 132px;
    height: 132px;
    border-radius: 50%;
    transition: opacity 0.3s, transform 0.2s var(--ease);
  }
  .mini:hover {
    transform: scale(1.04);
  }
  .mini canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .mini.dim {
    opacity: 0;
    pointer-events: none;
  }
  .stick {
    position: fixed;
    left: 22px;
    bottom: max(22px, env(safe-area-inset-bottom));
    width: 124px;
    height: 124px;
    border-radius: 50%;
    background: rgba(23, 21, 50, 0.5);
    border: 2px solid rgba(246, 236, 217, 0.3);
    display: grid;
    place-items: center;
    touch-action: none;
  }
  .stick i {
    width: 52px;
    height: 52px;
    border-radius: 50%;
    background: var(--cream);
    opacity: 0.9;
  }
  .fm {
    position: fixed;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px 10px 12px;
    border-radius: 14px;
    background: var(--ink-soft);
    border: 1px solid var(--line);
    backdrop-filter: blur(10px);
    text-align: left;
    transition: border-color 0.2s, transform 0.2s var(--ease);
    animation: fade 0.6s 0.4s both;
  }
  .fm:hover {
    border-color: #ff8fb1;
    transform: translateY(-50%) translateX(3px);
  }
  .fm-bars {
    display: flex;
    align-items: flex-end;
    gap: 3px;
    height: 20px;
  }
  .fm-bars i {
    width: 3px;
    height: 100%;
    border-radius: 2px;
    background: #ff8fb1;
    transform-origin: bottom;
    animation: fm 1.1s ease-in-out infinite;
  }
  .fm-bars i:nth-child(2) {
    animation-delay: -0.35s;
  }
  .fm-bars i:nth-child(3) {
    animation-delay: -0.7s;
  }
  .fm-bars i:nth-child(4) {
    animation-delay: -0.2s;
  }
  .fm-text {
    display: grid;
    line-height: 1.1;
  }
  .fm-text b {
    font-family: var(--mono);
    font-size: 15px;
    font-weight: 500;
    letter-spacing: 0.08em;
  }
  .fm-text small {
    font-size: 11px;
    color: var(--cream-dim);
    white-space: nowrap;
  }
  @keyframes fm {
    0%,
    100% {
      transform: scaleY(0.3);
    }
    50% {
      transform: scaleY(1);
    }
  }
  .toasts {
    position: fixed;
    top: 70px;
    left: 16px;
    display: grid;
    gap: 8px;
    pointer-events: none;
    z-index: 5;
  }
  .toast {
    display: grid;
    padding: 10px 16px 10px 14px;
    border-radius: 12px;
    background: var(--ink);
    border-left: 4px solid var(--accent);
    max-width: min(300px, calc(100vw - 32px));
    line-height: 1.3;
    animation: toast 3.8s var(--ease) both;
  }
  .toast strong {
    font-size: 16px;
  }
  .toast strong::before {
    content: '+ ';
    color: var(--accent);
  }
  .toast span {
    font-size: 13px;
    color: var(--cream-dim);
  }

  /* ---------- plain reading view ---------- */
  .read {
    position: fixed;
    inset: 0;
    overflow-y: auto;
    background: var(--ink);
  }
  .read-inner {
    max-width: 720px;
    margin: 0 auto;
    padding: clamp(32px, 8vw, 96px) 20px 96px;
  }
  .read h1 {
    font-size: clamp(48px, 9vw, 96px);
  }
  .read .lede {
    margin-bottom: 24px;
  }
  .read section {
    margin-top: 64px;
    padding-top: 28px;
    border-top: 4px solid var(--accent);
  }

  @media (max-width: 640px) {
    .panel {
      top: auto;
      left: 8px;
      right: 8px;
      bottom: 8px;
      width: auto;
      max-height: 68dvh;
      padding: 24px 20px 20px;
      animation-name: sheet;
    }
    .mini {
      width: 104px;
      height: 104px;
    }
    .brand span {
      display: none;
    }
    .chip.plain {
      display: none;
    }
    .fm {
      top: 38%;
      left: 8px;
      padding: 8px 10px;
    }
    .fm-text small {
      display: none;
    }
    .chip {
      padding: 7px 11px;
      font-size: 13px;
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(24px);
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
  @keyframes drop {
    from {
      opacity: 0;
      transform: translateY(-8px);
    }
  }
  @keyframes slide {
    from {
      opacity: 0;
      transform: translateX(32px);
    }
  }
  @keyframes sheet {
    from {
      opacity: 0;
      transform: translateY(32px);
    }
  }
  @keyframes pop {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(10px) scale(0.96);
    }
  }
  @keyframes toast {
    0% {
      opacity: 0;
      transform: translateX(-16px);
    }
    8%,
    88% {
      opacity: 1;
      transform: none;
    }
    100% {
      opacity: 0;
    }
  }
</style>
