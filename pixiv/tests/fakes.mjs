export function fakeStore(init = {}) {
  const m = new Map(Object.entries(init));
  const listeners = new Map();
  return {
    map: m,
    get: (k, d) => (m.has(k) ? structuredClone(m.get(k)) : d),
    set: (k, v) => { m.set(k, structuredClone(v)); (listeners.get(k) || []).forEach((fn) => fn(v)); },
    del: (k) => { m.delete(k); },
    keys: () => [...m.keys()],
    onChange: (k, fn) => { if (!listeners.has(k)) listeners.set(k, []); listeners.get(k).push(fn); },
  };
}
export function work(id, extra = {}) {
  return { id: String(id), bookmarkCount: 10, createDate: '2026-01-01T00:00:00+09:00', xRestrict: 0, aiType: 1,
    userId: '1', tags: ['a'], title: 't' + id, userName: 'u', url: 'https://i.pximg.net/x.jpg', pageCount: 1, illustType: 0, ...extra };
}
// A one-name stand-in for navigator.locks: exclusive, FIFO, ifAvailable and AbortSignal.
export function fakeLocks() {
  let held = false;
  const queue = [];
  function grantNext() {
    while (queue.length) {
      const w = queue.shift();
      if (w.aborted) continue;
      w.grant();
      return;
    }
  }
  return {
    get held() { return held; },
    request(name, opts, cb) {
      if (typeof opts === 'function') { cb = opts; opts = {}; }
      if (opts.ifAvailable && held) return Promise.resolve(cb(null));
      return new Promise((resolve, reject) => {
        const w = {
          aborted: false,
          async grant() {
            held = true;
            try { resolve(await cb({ name })); } catch (e) { reject(e); } finally { held = false; grantNext(); }
          },
        };
        if (opts.signal) opts.signal.addEventListener('abort', () => { w.aborted = true; reject(new DOMException('aborted', 'AbortError')); });
        if (!held) w.grant(); else queue.push(w);
      });
    },
  };
}
