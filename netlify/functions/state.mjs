// Wspólny stan listy zamówień (ilości + dodane pozycje + zmiany pozycji), zapisany w Netlify Blobs.
// GET  /api/state  -> cały stan
// POST /api/state  -> scala zmiany z telefonu (wygrywa nowszy znacznik czasu dla każdej pozycji), zwraca cały stan
import { getStore } from "@netlify/blobs";

const KEY = "state";
// Kategorie (nowe) + dawne zakładki (pozycje dodane ręcznie przed zmianą mają jeszcze stare id)
const CATS = ["nab", "pus", "war", "mie", "ole", "zbo", "inn"];
const TABS = [...CATS, "w", "v", "m", "p", "d"];
const MAX_CUSTOM = 500;
const MAX_OVERRIDES = 1000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const clean = (s) => ({
  q: isObj(s?.q) ? s.q : {},
  c: isObj(s?.c) ? s.c : {},
  p: isObj(s?.p) ? s.p : {},
  o: isObj(s?.o) ? s.o : {},
});

function merge(base, inc) {
  const maxT = Date.now() + 60_000;

  for (const [id, e] of Object.entries(inc.q)) {
    if (id.length > 80 || !Array.isArray(e)) continue;
    const v = Number(e[0]);
    const t = Math.min(Number(e[1]), maxT);
    if (!Number.isFinite(v) || !Number.isFinite(t)) continue;
    const cur = base.q[id];
    if (!cur || t > cur[1]) base.q[id] = [Math.max(0, Math.min(100000, v)), t];
  }

  // Ceny (Chefs Culinar): p[id] = [cena w zł albo null, czas]
  for (const [id, e] of Object.entries(inc.p)) {
    if (id.length > 80 || !Array.isArray(e)) continue;
    const v = e[0] === null ? null : Number(e[0]);
    const t = Math.min(Number(e[1]), maxT);
    if (v !== null && (!Number.isFinite(v) || v < 0 || v > 100000)) continue;
    if (!Number.isFinite(t)) continue;
    const cur = base.p[id];
    if (!cur || t > cur[1]) base.p[id] = [v, t];
  }

  for (const [id, e] of Object.entries(inc.c)) {
    if (id.length > 40 || !isObj(e)) continue;
    if (!TABS.includes(e.tab) || typeof e.u !== "string" || !e.u.trim() || e.u.length > 12) continue;
    if (typeof e.n !== "string" || !e.n.trim() || e.n.length > 80) continue;
    const t = Math.min(Number(e.t), maxT);
    if (!Number.isFinite(t)) continue;
    const cur = base.c[id];
    if (!cur && Object.keys(base.c).length >= MAX_CUSTOM) continue;
    if (!cur || t > cur.t) base.c[id] = { tab: e.tab, n: e.n.trim(), u: e.u, t, del: e.del === true };
  }

  // Zmiany pozycji: o[id] = { n, u, s, g, m, cat, t } albo { x: true, t } (przywrócenie domyślnych)
  for (const [id, e] of Object.entries(inc.o)) {
    if (id.length > 80 || !isObj(e)) continue;
    const t = Math.min(Number(e.t), maxT);
    if (!Number.isFinite(t)) continue;
    const cur = base.o[id];
    if (!cur && Object.keys(base.o).length >= MAX_OVERRIDES) continue;
    if (cur && t <= cur.t) continue;
    if (e.x === true) {
      base.o[id] = { x: true, t };
      continue;
    }
    if (typeof e.n !== "string" || !e.n.trim() || e.n.length > 80) continue;
    if (typeof e.u !== "string" || !e.u.trim() || e.u.length > 12) continue;
    const s = Number(e.s);
    if (!Number.isFinite(s) || s <= 0 || s > 100000) continue;
    let m = null;
    if (e.m !== null && e.m !== undefined) {
      m = Number(e.m);
      if (!Number.isFinite(m) || m < 0 || m > 100000) continue;
    }
    if (!CATS.includes(e.cat)) continue;
    const g = typeof e.g === "string" ? e.g.trim().slice(0, 30) : "";
    base.o[id] = { n: e.n.trim(), u: e.u.trim(), s, g, m, cat: e.cat, t };
  }
  return base;
}

export default async (req) => {
  const store = getStore({ name: "zamowienia", consistency: "strong" });

  if (req.method === "GET") {
    return json(clean(await store.get(KEY, { type: "json" })));
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Niepoprawny JSON" }, 400);
    }
    const base = clean(await store.get(KEY, { type: "json" }));
    merge(base, clean(body));
    await store.setJSON(KEY, base);
    return json(base);
  }

  return json({ error: "Metoda niedozwolona" }, 405);
};

export const config = { path: "/api/state" };
