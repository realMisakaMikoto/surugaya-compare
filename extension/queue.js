(function (S) {
  'use strict';
  S.Queue = class {
    constructor(limit = 2, interval = 1000) {
      this.limit = limit; this.interval = interval; this.active = 0;
      this.jobs = []; this.next = new Map(); this.running = new Set(); this.timer = null;
    }
    run(site, task) {
      return new Promise((resolve, reject) => { this.jobs.push({site, task, resolve, reject}); this.pump(); });
    }
    pump() {
      clearTimeout(this.timer);
      while (this.active < this.limit) {
        const now = Date.now();
        const index = this.jobs.findIndex(j => !this.running.has(j.site) && (this.next.get(j.site) || 0) <= now);
        if (index < 0) break;
        const job = this.jobs.splice(index, 1)[0];
        this.next.set(job.site, now + this.interval);
        this.running.add(job.site); this.active++;
        Promise.resolve().then(job.task).then(job.resolve, job.reject).finally(() => {
          this.active--; this.running.delete(job.site); this.pump();
        });
      }
      const waiting = this.jobs.filter(j => !this.running.has(j.site));
      if (waiting.length && this.active < this.limit) {
        const wait = Math.max(1, Math.min(...waiting.map(j => (this.next.get(j.site) || 0) - Date.now())));
        this.timer = setTimeout(() => this.pump(), wait);
      }
    }
  };
  S.Cache = class {
    constructor(entries = [], ttl = 300000, max = 500) {
      this.items = new Map(entries); this.ttl = ttl; this.max = max;
    }
    get(key) {
      const value = this.items.get(key);
      if (!value || Date.now() - value.checkedAt >= this.ttl) { this.items.delete(key); return null; }
      this.items.delete(key); this.items.set(key, value);
      return value;
    }
    set(key, value) {
      this.items.delete(key); this.items.set(key, value);
      while (this.items.size > this.max) this.items.delete(this.items.keys().next().value);
    }
  };
})(globalThis.SG);
