// Data layer: Firebase Firestore when configured, else LOCAL rehearsal mode
// (same browser, several tabs share state through localStorage).
(function () {
  const C = window.APP_CONFIG;
  // Session id: ?s=... in the URL (test sessions), else presenter's saved test id, else config (LIVE)
  C.liveSession = C.liveSession || C.sessionId;
  let qs = null; try { qs = new URLSearchParams(location.search).get("s"); } catch (e) {}
  let sid = qs || C.liveSession;
  if (!qs && window.HOST_PAGE) { try { const o = localStorage.getItem("host_sid"); if (o) sid = o; } catch (e) {} }
  C.sessionId = sid;
  const SID = sid;
  const CONFIGURED = !!(C.firebase && !/PASTE/.test(C.firebase.projectId));
  const FB = CONFIGURED && typeof firebase !== "undefined";
  const ms = t => t == null ? null : (typeof t === "number" ? t : (t.toMillis ? t.toMillis() : null));
  const norm = d => { if (!d) return d; const o = Object.assign({}, d); ["t", "openedAt", "updated"].forEach(k => { if (k in o) o[k] = ms(o[k]); }); return o; };
  let api;

  if (FB) {
    firebase.initializeApp(C.firebase);
    const db = firebase.firestore();
    const root = db.collection("aiops").doc(SID);
    const TS = () => firebase.firestore.FieldValue.serverTimestamp();
    api = {
      mode: "firebase", stamp: TS,
      watchSession: (cb, err) => root.onSnapshot(s => cb(s.exists ? norm(s.data()) : {}), err),
      setSession: o => root.set(Object.assign({}, o, { updated: TS() }), { merge: true }),
      watchBoard: cb => root.collection("board").doc("main").onSnapshot(s => cb(s.exists ? s.data() : {})),
      setBoard: o => root.collection("board").doc("main").set(o),
      addPlayer: (pid, d) => root.collection("players").doc(pid).set(Object.assign({}, d, { t: TS() })),
      watchPlayers: cb => root.collection("players").onSnapshot(s => cb(s.docs.map(x => Object.assign({ id: x.id }, norm(x.data()))))),
      addAnswer: (pid, item, choice) => root.collection("answers").doc(pid + "_" + item).set({ pid, item, choice, t: TS() }),
      watchAnswers: (item, cb) => root.collection("answers").where("item", "==", item).onSnapshot(s => cb(s.docs.map(x => norm(x.data())))),
      addAsk: d => root.collection("asks").add(Object.assign({}, d, { t: TS() })),
      watchAsks: cb => root.collection("asks").onSnapshot(s => cb(s.docs.map(x => Object.assign({ id: x.id }, norm(x.data())))))
    };
  } else {
    const LK = "aiops_local_" + SID;
    let mem = {};
    const subs = new Set();
    let bc = null; try { bc = new BroadcastChannel(LK); } catch (e) {}
    const load = () => { try { return JSON.parse(localStorage.getItem(LK)) || {}; } catch (e) { return JSON.parse(JSON.stringify(mem)); } };
    const base = () => { const s = load(); s.session = s.session || {}; s.board = s.board || {}; s.players = s.players || {}; s.answers = s.answers || {}; s.asks = s.asks || []; return s; };
    const fire = () => subs.forEach(f => { try { f(); } catch (e) { console.error(e); } });
    const save = s => { mem = s; try { localStorage.setItem(LK, JSON.stringify(s)); } catch (e) {} fire(); if (bc) bc.postMessage(1); };
    if (bc) bc.onmessage = fire;
    window.addEventListener("storage", e => { if (e.key === LK) fire(); });
    const sub = f => { subs.add(f); setTimeout(f, 0); return () => subs.delete(f); };
    const deny = () => Promise.reject({ code: "permission-denied" });
    api = {
      mode: "local", stamp: () => Date.now(),
      watchSession: cb => sub(() => cb(base().session)),
      setSession: o => { const s = base(); Object.assign(s.session, o, { updated: Date.now() }); save(s); return Promise.resolve(); },
      watchBoard: cb => sub(() => cb(base().board)),
      setBoard: o => { const s = base(); s.board = o; save(s); return Promise.resolve(); },
      addPlayer: (pid, d) => { const s = base(); s.players[pid] = Object.assign({}, d, { t: Date.now() }); save(s); return Promise.resolve(); },
      watchPlayers: cb => sub(() => { const p = base().players; cb(Object.keys(p).map(id => Object.assign({ id }, p[id]))); }),
      addAnswer: (pid, item, choice) => {
        const s = base(), id = pid + "_" + item;
        if (s.answers[id] || s.session.cur !== item || s.session.phase !== "open") return deny();
        s.answers[id] = { pid, item, choice, t: Date.now() }; save(s); return Promise.resolve();
      },
      watchAnswers: (item, cb) => sub(() => cb(Object.values(base().answers).filter(a => a.item === item))),
      addAsk: d => { const s = base(); s.asks.push(Object.assign({ id: "a" + Date.now() + Math.random().toString(36).slice(2, 6) }, d, { t: Date.now() })); save(s); return Promise.resolve(); },
      watchAsks: cb => sub(() => cb(base().asks)),
      reset: () => save({})
    };
  }
  api.blocked = CONFIGURED && !FB;
  window.AIDB = api;
})();
