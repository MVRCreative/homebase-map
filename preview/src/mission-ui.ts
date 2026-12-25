import { formatDistance } from '../../cartography/measure.mjs';
import {
  captureProgress, captureRemainingMs, deadlineRemainingMs, formatDuration, phaseLabel, proximityBand,
  type MissionState,
} from '../../missions/capture.mjs';
import { XP_PER_LEVEL, levelFromXp, xpIntoLevel, type MissionHistoryEntry, type PlayerProgress } from '../../missions/progress.mjs';
import type { Objective } from '../../places/objectives.mjs';

export interface HudModel {
  objective: Objective;
  mission: MissionState;
  distanceM: number | null;
  now: number;
}

export function mapsUrl(latitude: number, longitude: number): string {
  const apple = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (apple) return `https://maps.apple.com/?daddr=${latitude},${longitude}&dirflg=w`;
  return `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;
}

export function pulse(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* Vibration is optional. */
  }
}

export function paintHud(hud: HTMLElement, model: HudModel, actions: {
  onAbort: () => void;
  onNavigate: () => void;
  onCenter: () => void;
  canCenter: boolean;
  following: boolean;
}): void {
  const { objective, mission, distanceM, now } = model;
  const band = proximityBand(distanceM, objective.radius_m);
  const capturing = mission.phase === 'capturing';
  hud.hidden = false;
  hud.dataset.phase = mission.phase;
  hud.dataset.proximity = band;
  hud.replaceChildren();

  const head = document.createElement('div');
  head.className = 'hud-head';
  const kicker = document.createElement('p');
  kicker.className = 'hud-kicker';
  kicker.textContent = phaseLabel(mission.phase);
  const title = document.createElement('p');
  title.className = 'mission-title';
  title.textContent = objective.name;
  head.append(kicker, title);

  const metrics = document.createElement('div');
  metrics.className = 'hud-metrics';
  metrics.append(
    metric('Time', formatDuration(deadlineRemainingMs(mission, objective.time_limit_s, now)), 'mission-timer'),
    metric('Distance', distanceM == null ? '—' : formatDistance(distanceM), 'mission-distance'),
    metric('Status', statusCopy(mission), 'mission-state'),
  );

  hud.append(head, metrics);

  if (capturing || mission.accumulatedMs > 0) {
    const capture = document.createElement('div');
    capture.className = 'capture-meter';
    const label = document.createElement('p');
    label.className = 'hud-kicker';
    label.textContent = `Capture ${formatDuration(captureRemainingMs(mission, objective.duration_s, now))}`;
    const track = document.createElement('div');
    track.className = 'capture-track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    const pct = Math.round(captureProgress(mission, objective.duration_s, now) * 100);
    track.setAttribute('aria-valuenow', String(pct));
    const fill = document.createElement('span');
    fill.style.width = `${pct}%`;
    track.append(fill);
    capture.append(label, track);
    hud.append(capture);
  }

  const row = document.createElement('div');
  row.className = 'hud-actions';
  row.append(
    hudButton('Navigate', actions.onNavigate, 'navigate'),
    hudButton('Center', actions.onCenter, 'center', { disabled: !actions.canCenter, pressed: actions.following }),
    hudButton('Abort', actions.onAbort, 'abort'),
  );
  hud.append(row);
}

export function clearHud(hud: HTMLElement): void {
  hud.hidden = true;
  hud.replaceChildren();
  delete hud.dataset.phase;
  delete hud.dataset.proximity;
}

export function showBanner(banner: HTMLElement, message: string, tone: 'info' | 'alert' = 'info'): void {
  banner.hidden = false;
  banner.dataset.tone = tone;
  banner.textContent = message;
}

export function hideBanner(banner: HTMLElement): void {
  banner.hidden = true;
  banner.textContent = '';
}

export function showConfirm(root: HTMLElement, options: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}): void {
  root.hidden = false;
  root.replaceChildren();
  const card = document.createElement('div');
  card.className = 'confirm-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'confirm-title');
  const title = document.createElement('p');
  title.id = 'confirm-title';
  title.className = 'overlay-kicker';
  title.textContent = options.title;
  const body = document.createElement('p');
  body.textContent = options.body;
  const row = document.createElement('div');
  row.className = 'row-actions';
  const cancel = button('Keep mission', options.onCancel);
  const confirm = button(options.confirmLabel, options.onConfirm);
  confirm.className = 'danger';
  row.append(cancel, confirm);
  card.append(title, body, row);
  root.append(card);
  cancel.focus();
}

export function hideConfirm(root: HTMLElement): void {
  root.hidden = true;
  root.replaceChildren();
}

export function showOutcome(root: HTMLElement, options: {
  kind: 'complete' | 'failed' | 'aborted';
  objectiveName: string;
  xpEarned: number;
  progress: PlayerProgress;
  previousXp: number;
  onContinue: () => void;
}): void {
  root.hidden = false;
  root.dataset.kind = options.kind;
  root.replaceChildren();
  const panel = document.createElement('div');
  panel.className = 'outcome-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'outcome-title');

  if (options.kind === 'complete') {
    const rings = document.createElement('div');
    rings.className = 'objective-rings';
    rings.setAttribute('aria-hidden', 'true');
    rings.append(document.createElement('span'), document.createElement('span'), document.createElement('span'));
    panel.append(rings);
    const scan = document.createElement('div');
    scan.className = 'scan-line';
    scan.setAttribute('aria-hidden', 'true');
    panel.append(scan);
  }

  const kicker = document.createElement('p');
  kicker.id = 'outcome-title';
  kicker.className = 'overlay-kicker';
  kicker.textContent = options.kind === 'complete' ? 'MISSION COMPLETE' : options.kind === 'failed' ? 'MISSION FAILED' : 'MISSION ABORTED';
  const name = document.createElement('p');
  name.className = 'outcome-name';
  name.textContent = options.objectiveName;
  panel.append(kicker, name);

  if (options.kind === 'complete') {
    const secured = document.createElement('p');
    secured.className = 'secured';
    secured.textContent = 'Objective secured';
    const xp = document.createElement('p');
    xp.className = 'xp-earned';
    xp.textContent = `+${options.xpEarned} XP`;
    panel.append(secured, xp);
  } else {
    const note = document.createElement('p');
    note.className = 'quiet';
    note.textContent = options.kind === 'failed' ? 'The mission deadline expired. No XP awarded.' : 'The mission was withdrawn. No XP awarded.';
    panel.append(note);
  }

  const level = levelFromXp(options.progress.totalXp);
  const into = xpIntoLevel(options.progress.totalXp);
  const stats = document.createElement('dl');
  stats.className = 'outcome-stats';
  stats.append(
    stat('Total XP', String(options.progress.totalXp), 'total-xp'),
    stat('Level', String(level)),
    stat('Progress', `${into} / ${XP_PER_LEVEL} XP`),
  );
  panel.append(stats);

  const track = document.createElement('div');
  track.className = 'level-track';
  const fill = document.createElement('span');
  fill.style.width = `${Math.round((into / XP_PER_LEVEL) * 100)}%`;
  track.append(fill);
  panel.append(track);

  const cont = button('Continue', options.onContinue);
  cont.className = 'continue';
  panel.append(cont);
  root.append(panel);
  cont.focus();

  if (options.kind === 'complete') animateXp(root.querySelector('#total-xp'), options.previousXp, options.progress.totalXp);
}

export function hideOutcome(root: HTMLElement): void {
  root.hidden = true;
  root.replaceChildren();
  delete root.dataset.kind;
}

export function paintHistory(root: HTMLElement, progress: PlayerProgress): void {
  root.replaceChildren();
  const summary = document.createElement('div');
  summary.className = 'history-summary';
  const completed = progress.history.filter((entry) => entry.outcome === 'complete').length;
  summary.append(
    summaryStat('Total XP', String(progress.totalXp)),
    summaryStat('Level', String(levelFromXp(progress.totalXp))),
    summaryStat('Completed', String(completed)),
  );
  root.append(summary);

  if (!progress.history.length) {
    const empty = document.createElement('p');
    empty.className = 'quiet';
    empty.textContent = 'No missions recorded yet.';
    root.append(empty);
    return;
  }

  const list = document.createElement('ol');
  list.className = 'history-list';
  for (const entry of progress.history) list.append(historyRow(entry));
  root.append(list);
}

function historyRow(entry: MissionHistoryEntry): HTMLElement {
  const item = document.createElement('li');
  item.className = 'history-row';
  item.dataset.outcome = entry.outcome;
  const name = document.createElement('p');
  name.className = 'mission-title';
  name.textContent = entry.name;
  const meta = document.createElement('p');
  meta.className = 'quiet';
  const when = entry.endedAt ? new Date(entry.endedAt).toLocaleString() : '—';
  meta.textContent = `${phaseLabel(entry.outcome === 'complete' ? 'complete' : entry.outcome)} · ${when} · ${entry.xp} XP`;
  item.append(name, meta);
  return item;
}

function statusCopy(mission: MissionState): string {
  if (mission.phase === 'capturing') {
    if (mission.presence === 'stale') return 'Hold · signal stale';
    if (mission.presence === 'uncertain') return 'Hold · GPS uncertain';
    return 'Inside perimeter';
  }
  if (mission.presence === 'stale') return 'Waiting for GPS';
  if (mission.presence === 'uncertain') return 'GPS uncertain';
  if (mission.phase === 'accepted') return 'Accepted';
  return 'En route';
}

function metric(label: string, value: string, id: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'hud-metric';
  const kicker = document.createElement('p');
  kicker.className = 'hud-kicker';
  kicker.textContent = label;
  const text = document.createElement('p');
  text.id = id;
  text.textContent = value;
  wrap.append(kicker, text);
  return wrap;
}

function summaryStat(label: string, value: string): HTMLElement {
  const wrap = document.createElement('div');
  const kicker = document.createElement('p');
  kicker.className = 'hud-kicker';
  kicker.textContent = label;
  const text = document.createElement('p');
  text.className = 'total';
  text.textContent = value;
  wrap.append(kicker, text);
  return wrap;
}

function stat(label: string, value: string, id?: string): HTMLElement {
  const wrap = document.createElement('div');
  const dt = document.createElement('dt');
  dt.textContent = label;
  const dd = document.createElement('dd');
  if (id) dd.id = id;
  dd.textContent = value;
  wrap.append(dt, dd);
  return wrap;
}

function button(label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = label;
  el.disabled = disabled;
  el.addEventListener('click', onClick);
  return el;
}

function hudButton(
  label: string,
  onClick: () => void,
  kind: 'navigate' | 'center' | 'abort',
  options: { disabled?: boolean; pressed?: boolean } = {},
): HTMLButtonElement {
  const el = button(label, onClick, Boolean(options.disabled));
  el.classList.add(kind);
  if (kind === 'center') el.setAttribute('aria-pressed', options.pressed ? 'true' : 'false');
  return el;
}

function animateXp(node: Element | null, from: number, to: number): void {
  if (!(node instanceof HTMLElement)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) {
    node.textContent = String(to);
    return;
  }
  const start = performance.now();
  const duration = 700;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    node.textContent = String(Math.round(from + (to - from) * t));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
