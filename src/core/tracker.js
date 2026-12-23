import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { isDue } from './clock.js';
import { ensureDevice } from './device.js';
import { readHints } from './hints.js';
import { transcriptRoots } from './paths.js';
import { fetchQuota } from './quota.js';
import { listTranscripts, lookAgain, scan } from './scanner.js';
import { openStore } from './store.js';
import { liveUsage, periodStarts, summarize, usageInLimit } from './summary.js';
import { forgetOthers, listDevices, sync } from './sync.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const TICK = 30 * SECOND;
const SYNC_EVERY = 10 * MINUTE;

// Asking for the plan limits too often gets refused, sometimes for hours, and Claude Code and other apps
// ask as well. So this app asks rarely, and waits longer after every refusal.
const QUOTA_EVERY = 15 * MINUTE;
const QUOTA_WHEN_QUIET = 30 * MINUTE; // nothing was used on this computer since the last answer
const QUOTA_WHEN_ASKED = 10 * MINUTE; // a person pressed refresh or opened the window
const QUOTA_AFTER_SETUP = 10 * SECOND; // the same, when Claude Code had nothing to ask with
const NOT_SET_UP = ['not-installed', 'outdated', 'signed-out'];
const QUOTA_AFTER_REFUSALS = [15, 30, 60, 120, 240].map((minutes) => minutes * MINUTE);

// While someone watches the live view. New usage is in files that were written to a moment ago.
const LIVE_TICK = SECOND;
const LIVE_LIST_EVERY = 5 * SECOND; // looking for new files takes longer than looking at known ones
const RECENT = 10 * MINUTE;

const zoneIsFixed = process.env.TZ !== undefined;

const withoutUsage = (quota) => quota?.limits.map((limit) => ({ ...limit, used: null })) ?? null;

// Keeps the numbers current. Emits "state" whenever there is something new to show, "live" while
// someone watches, and "problem" when an update failed; the next update tries again.
export class Tracker extends EventEmitter {
  #store;
  #device;
  #settings;
  #dataDir;
  #roots;
  #fetchQuota;
  #timer;
  #liveTimer = null;
  #liveBasedOn;
  #recentFiles = [];
  #listedAt = 0;
  #stopped = false;
  #updating = null;
  #updateAgain = false;
  #progress = 0; // of the first scan, which can take a while; stays at 1 afterwards
  #quota; // last successful answer
  #quotaProblem = null;
  #quotaAskedAt;
  #refusals; // how often in a row
  #askingQuota = false;
  #sync = { syncedAt: null, problem: null };
  #syncTriedAt = 0;
  #totals = { basedOn: null };

  constructor(dataDir, settings, { roots = transcriptRoots, quota = fetchQuota } = {}) {
    super();
    fs.mkdirSync(dataDir, { recursive: true });
    this.#dataDir = dataDir;
    this.#settings = settings;
    this.#roots = roots;
    this.#fetchQuota = quota;
    this.#store = openStore(path.join(dataDir, 'usage.db'));
    this.#device = ensureDevice(this.#store);
    this.#quota = JSON.parse(this.#store.meta('quota') ?? 'null');
    this.#quotaAskedAt = Number(this.#store.meta('quotaAskedAt') ?? 0); // also counts after a restart
    this.#refusals = Number(this.#store.meta('quotaRefusals') ?? 0);
  }

  start() {
    this.#timer = setInterval(() => this.#update(), TICK);
    return this.#update();
  }

  async stop() {
    this.#stopped = true;
    clearInterval(this.#timer);
    clearInterval(this.#liveTimer);
    await this.#updating;
    this.#store.close();
  }

  configure(settings) {
    if (settings.syncFolder !== this.#settings.syncFolder) {
      this.#syncTriedAt = 0;
      this.#sync = { syncedAt: null, problem: null };
    }
    this.#settings = settings;
    return this.#update();
  }

  // For when a person wants fresh numbers now, instead of at the next scheduled time.
  refresh() {
    this.#syncTriedAt = 0;
    const wait = NOT_SET_UP.includes(this.#quotaProblem) ? QUOTA_AFTER_SETUP : QUOTA_WHEN_ASKED;
    if (!this.#refusals && isDue(this.#quotaAskedAt, wait)) this.#quotaAskedAt = 0;
    return this.#update();
  }

  // Turns the live view on or off. It only reads files on this computer and never asks for plan limits.
  watch(isOn) {
    clearInterval(this.#liveTimer);
    this.#liveTimer = null;
    if (!isOn) return;
    this.#liveBasedOn = null;
    this.#liveTimer = setInterval(() => this.#lookForUsage(), LIVE_TICK);
    this.#lookForUsage();
  }

  // Updates everything now. If an update is already running, does it once more afterwards.
  #update() {
    this.#updateAgain = true;
    this.#updating ??= this.#runUpdates();
    return this.#updating;
  }

  async #runUpdates() {
    await null; // so that #updating is set before it can be cleared again
    while (this.#updateAgain) {
      this.#updateAgain = false;
      this.#updateQuota(); // runs beside the scan, because the answer takes several seconds
      try {
        await scan(this.#store, this.#listFiles(Date.now()), (progress) => this.#reportProgress(progress));
        this.#progress = 1;
        this.#emitLive();
        this.#updateSync();
        this.#store.backup();
        this.#emitState();
      } catch (error) {
        this.emit('problem', error.message);
      }
    }
    this.#updating = null;
  }

  #listFiles(now) {
    const files = listTranscripts(this.#roots());
    this.#recentFiles = files.filter((file) => now - file.mtime < RECENT);
    this.#listedAt = now;
    return files;
  }

  // Does nothing while an update is running, because that finds new usage as well.
  #lookForUsage() {
    this.#updating ??= this.#lookOnce();
  }

  async #lookOnce() {
    await null; // so that #updating is set before it is cleared again
    const now = Date.now();
    try {
      const files = isDue(this.#listedAt, LIVE_LIST_EVERY, now) ? this.#listFiles(now) : lookAgain(this.#recentFiles);
      await scan(this.#store, files);
      this.#emitLive();
    } catch (error) {
      this.emit('problem', error.message);
    }
    this.#updating = null;
    if (this.#updateAgain) await this.#update();
  }

  // Also says something when nothing was used for a while, because the requests of the last minute change.
  #emitLive() {
    if (!this.#liveTimer || this.#progress < 1) return;
    const live = liveUsage(this.#store);
    const basedOn = JSON.stringify([live.today, live.requests.map((request) => request.id)]);
    if (basedOn === this.#liveBasedOn) return;
    this.#liveBasedOn = basedOn;
    this.emit('live', live);
  }

  #reportProgress(progress) {
    if (progress - this.#progress < 0.01) return;
    this.#progress = Math.min(progress, 0.99);
    this.#emitState();
  }

  #quotaIsDue(now) {
    const justReset = (limit) => limit.resetsAt && limit.resetsAt < now && this.#quotaAskedAt < limit.resetsAt;
    const usual = this.#store.lastTimestamp() > this.#quotaAskedAt ? QUOTA_EVERY : QUOTA_WHEN_QUIET;
    const wait = QUOTA_AFTER_REFUSALS[Math.min(this.#refusals, QUOTA_AFTER_REFUSALS.length) - 1] ?? usual;
    return isDue(this.#quotaAskedAt, wait, now) || (!this.#refusals && this.#quota?.limits.some(justReset));
  }

  async #updateQuota() {
    if (this.#askingQuota || !this.#quotaIsDue(Date.now())) return;
    this.#askingQuota = true;
    this.#quotaAskedAt = Date.now();
    this.#store.setMeta('quotaAskedAt', this.#quotaAskedAt);
    const answer = await this.#fetchQuota(this.#dataDir).catch(() => ({ ok: false, reason: 'failed' }));
    this.#askingQuota = false;
    if (this.#stopped) return;
    this.#quotaProblem = answer.ok ? null : answer.reason;
    this.#refusals = answer.reason === 'busy' ? this.#refusals + 1 : 0;
    if (answer.ok) this.#quota = { limits: answer.limits, credits: answer.credits, fetchedAt: Date.now() };
    try {
      this.#store.setMeta('quotaRefusals', this.#refusals);
      if (answer.ok) this.#store.setMeta('quota', JSON.stringify(this.#quota));
      this.#emitState();
    } catch (error) {
      this.emit('problem', error.message);
    }
  }

  #updateSync() {
    const { syncFolder } = this.#settings;
    if (!syncFolder) forgetOthers(this.#store);
    if (!syncFolder || !isDue(this.#syncTriedAt, SYNC_EVERY)) return;
    this.#syncTriedAt = Date.now();
    this.#emitState(); // the cloud drive may have to download files first, which can take minutes
    try {
      const { syncedAt, problems } = sync(this.#store, syncFolder, this.#device);
      this.#sync = { syncedAt, problem: problems[0]?.message ?? null };
    } catch (error) {
      this.#sync = { ...this.#sync, problem: error.message };
    }
  }

  // Everything that is added up from the database. With a long history that takes a while, so it is
  // done again only when something it is based on has changed.
  #addUp(prices) {
    const { weekStart } = this.#settings;
    const limits = this.#quota?.limits ?? null;
    const basedOn = JSON.stringify([this.#store.changeCount(), periodStarts(new Date(), weekStart), limits, prices]);
    if (basedOn !== this.#totals.basedOn) {
      this.#totals = {
        basedOn,
        periods: summarize(this.#store, { weekStart, extraPrices: prices }),
        limits: limits?.map((limit) => ({ ...limit, used: usageInLimit(this.#store, limit, prices) })) ?? null,
      };
    }
    return this.#totals;
  }

  #emitState() {
    if (!zoneIsFixed) delete process.env.TZ; // makes Node look up the time zone again, in case the computer moved
    const { plan, prices } = readHints();
    const { periods, limits } = this.#progress === 1 ? this.#addUp(prices) : { periods: null, limits: withoutUsage(this.#quota) };
    this.emit('state', {
      progress: this.#progress,
      periods,
      quota: {
        plan,
        limits,
        credits: this.#quota?.credits ?? null,
        fetchedAt: this.#quota?.fetchedAt ?? null,
        problem: this.#quotaProblem,
        asking: this.#askingQuota,
      },
      sync: {
        folder: this.#settings.syncFolder ?? null,
        ...this.#sync,
        devices: [{ ...this.#device, id: '', updatedAt: Date.now() }, ...listDevices(this.#store)],
      },
      updatedAt: Date.now(),
    });
  }
}
