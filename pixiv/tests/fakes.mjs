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
