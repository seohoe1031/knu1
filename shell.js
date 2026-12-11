/* 본과 1학년 앱 — 껍데기
   1) GitHub 로 로그인 (Supabase Auth)  2) 회원인지 확인 (members 표)
   3) 비공개 저장소에서 앱 본체(_자동관리/app/app.html)와 기출 현황을 받아 화면에 올림
   4) 본체가 쓰는 window.claude.use("db"|"user") 를 Supabase 로 이어 줌 (Claude 아티팩트와 같은 코드가 그대로 돈다) */
(function(){
  const CFG = window.APP_CONFIG;
  const msgEl = document.getElementById('bootmsg');
  const h = s => String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const show = html => { if (msgEl) msgEl.innerHTML = html; };
  const busy = t => show(`<div class="spin" aria-hidden="true"></div><p>${h(t)}</p>`);

  /* 기능별 앱: knu1/<path>/index.html 이 window.APP_PATH 를 정해 두면 그 앱(apps.js)의 화면만 연다. 없으면 전체 허브 */
  const APPS = window.KNU1_APPS || [];
  const ME = window.APP_PATH ? (APPS.find(a => a.path === window.APP_PATH) || null) : null;
  const BASE = window.APP_PATH ? '../'.repeat(window.APP_PATH.split('/').length) : '';
  const HUB_URL = new URL(BASE || './', location.href).href;           // 로그인은 늘 허브 주소로 돌아온 뒤 원래 앱으로
  const appUrl = a => new URL(a.path + '/', HUB_URL).href;
  const APP_NAME = ME ? ME.name : '본과 1학년';
  const NEED_IDX = !ME || ME.views.some(v => v === 'gichul' || v === 'knuts');   // 기출 현황은 쓰는 앱만 받음
  const QUIZ = !!ME && ME.views.includes('quiz');      // 기출 풀이 앱: 본체 대신 _자동관리/quiz/app.html 을 연다

  if ('serviceWorker' in navigator) navigator.serviceWorker.register(BASE + 'sw.js', { scope: HUB_URL }).catch(() => {});

  if (!window.supabase || !CFG || /YOUR-/.test(CFG.supabaseUrl)) {
    show(`<p class="err">앱 설정이 아직 안 됐습니다.</p><p><code>config.js</code> 에 Supabase 주소와 키를 넣어 주세요.</p>`);
    return;
  }
  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });
  const TOKEN_KEY = 'knu1.gh_token';
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
    del: k => { try { localStorage.removeItem(k); } catch (e) {} },
  };
  sb.auth.onAuthStateChange((ev, session) => {
    if (session && session.provider_token) store.set(TOKEN_KEY, session.provider_token);
  });

  /* ── GitHub API ── */
  let GH_TOKEN = null;
  async function gh(path, opts = {}) {
    const res = await fetch('https://api.github.com/' + path, {
      method: opts.method || 'GET',
      headers: Object.assign({
        'Authorization': 'Bearer ' + GH_TOKEN,
        'Accept': opts.accept || 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      }, opts.body ? { 'Content-Type': 'application/json' } : {}),
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
    if (!res.ok) {
      const e = new Error('GitHub ' + res.status + ' ' + (await res.text().catch(() => '')).slice(0, 200));
      e.status = res.status; throw e;
    }
    if (opts.as === 'blob') return res.blob();
    if (opts.as === 'text') return res.text();
    return res.status === 204 ? null : res.json();
  }
  const enc = p => p.split('/').map(encodeURIComponent).join('/');
  const rawApi = (path, as = 'text', signal) =>
    gh(`repos/${CFG.repo}/contents/${enc(path)}?ref=main`, { accept: 'application/vnd.github.raw+json', as, signal });
  async function rawPublic(path, as = 'text', signal) {       // 손님: 공개 저장소에서 바로
    const res = await fetch(`https://raw.githubusercontent.com/${CFG.repo}/main/${enc(path)}`, { signal });
    if (!res.ok) { const e = new Error('GitHub ' + res.status); e.status = res.status; throw e; }
    return as === 'blob' ? res.blob() : res.text();
  }
  /* 공유용 앱(apps.js 의 qdata): 원본 저장소 대신 knu1 안 복사본(share/<이름>/data/)만 읽는다 — 원본 저장소 주소를 쓰지 않음.
     복사본은 원본 저장소의 _자동관리/tools/build_share.py 가 만든다 */
  const SHARE = ME && ME.qdata ? new URL(ME.qdata, location.href).href : null;
  async function rawShare(path, as = 'text', signal) {
    const res = await fetch(new URL(path.replace(/^_자동관리\/quiz\//, ''), SHARE), { signal, cache: 'no-cache' });
    if (!res.ok) { const e = new Error('share ' + res.status); e.status = res.status; throw e; }
    return as === 'blob' ? res.blob() : res.text();
  }
  let raw = SHARE ? rawShare : rawApi;
  const APP_DIR = '_자동관리/app/';   // 저장소에서 앱 본체가 있는 폴더

  /* ── 저장 공간: 아티팩트의 db 를 흉내 낸 Supabase 연결 ── */
  let LOGIN = '', ROLE = '';
  const PRIVATE = new Set(['memos', 'quiz']);   // 사람마다 따로 (시간표 날짜별 메모, 기출 풀이 기록)
  function makeDB(guest) {
    const scope = c => PRIVATE.has(c) ? LOGIN : '';
    const subs = {};
    const mapErr = e => {
      const x = new Error(e.message || String(e));
      x.code = (e.code === '42501' || /row-level security|permission/i.test(e.message || '')) ? 'invalid_argument' : (e.code || 'unknown');
      return x;
    };
    async function load(c) {
      const { data, error } = await sb.from('docs').select('id,data').eq('collection', c).eq('scope', scope(c));
      if (error) throw mapErr(error);
      return data || [];
    }
    async function emit(c) {
      const list = subs[c]; if (!list || !list.length) return;
      try {
        const rows = await load(c);
        const snap = { size: rows.length, docs: rows.map(r => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)) })) };
        list.forEach(s => { try { s.cb(snap); } catch (e) { console.error(e); } });
      } catch (e) { list.forEach(s => s.err && s.err(e)); }
    }
    async function upsert(c, id, data) {
      const { error } = await sb.from('docs').upsert({ collection: c, scope: scope(c), id, data, updated_by: LOGIN, updated_at: new Date().toISOString() });
      if (error) throw mapErr(error);
      emit(c);
    }
    async function del(c, id) {
      const { error } = await sb.from('docs').delete().eq('collection', c).eq('scope', scope(c)).eq('id', id);
      if (error) throw mapErr(error);
      emit(c);
    }
    function collection(c) {
      if (ACCT_ME && c === 'quiz') return acctCollection();   // 공유용 계정(qacct): 풀이 기록은 이름+비밀번호 계정에
      if (guest && PRIVATE.has(c)) {             // 손님: 메모는 이 기기에만
        const no = () => Promise.reject(Object.assign(new Error('guest'), { code: 'not_granted' }));
        return { onSnapshot(cb, err) { setTimeout(() => err && err(new Error('guest')), 0); return () => {}; },
                 doc() { return { set: no, update: no, delete: no, get: no }; }, add: no };
      }
      return {
        onSnapshot(cb, err) {
          const s = { cb, err }; (subs[c] = subs[c] || []).push(s);
          load(c).then(rows => cb({ size: rows.length, docs: rows.map(r => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)) })) }))
                 .catch(e => err && err(e));
          return () => { subs[c] = (subs[c] || []).filter(x => x !== s); };
        },
        doc(id) {
          return {
            set: v => upsert(c, id, v),
            update: async v => {
              const { data } = await sb.from('docs').select('data').eq('collection', c).eq('scope', scope(c)).eq('id', id).maybeSingle();
              return upsert(c, id, Object.assign({}, data && data.data, v));
            },
            delete: () => del(c, id),
            get: async () => {
              const { data, error } = await sb.from('docs').select('data').eq('collection', c).eq('scope', scope(c)).eq('id', id).maybeSingle();
              if (error) throw mapErr(error);
              return { id, exists: !!data, data: () => data && data.data };
            },
          };
        },
        add: async v => {
          const id = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/-/g, '').slice(0, 20);
          await upsert(c, id, v); return { id };
        },
      };
    }
    const refreshAll = () => { if (!document.hidden) Object.keys(subs).forEach(emit); };
    setInterval(refreshAll, 60000);
    document.addEventListener('visibilitychange', refreshAll);
    return { collection, doc: p => { const i = p.indexOf('/'); return collection(p.slice(0, i)).doc(p.slice(i + 1)); } };
  }

  /* ── 둘러보기 비밀번호 ── 관리자가 「앱 링크」 창에서 정한다. Supabase docs(settings/guest…)에 salt 와 해시만 둔다(비밀번호 자체는 어디에도 없음).
     공통 비밀번호는 id 'guest', 앱마다 따로 정한 것은 id 'guest@<앱 path>'(예: guest@2/quiz). 따로 정한 앱은 그것을, 아니면 공통을 묻는다.
     로그인 없이 들어오려면 이 비밀번호가 필요하고, 비밀번호가 바뀌면 전에 들어왔던 기기도 다시 물어본다.
     화면을 가리는 장치다: 저장소가 공개인 동안은 GitHub 에서 파일을 직접 여는 것까지 막지는 못한다.
     허브(knu1/, knu1/1/, knu1/2/)에 같이 보이는 화면은 그 허브의 비밀번호를 따른다. */
  const LOCK_ID = ME ? 'guest@' + ME.path : null;          // 이 앱만의 비밀번호 칸 (전체 허브는 공통만)
  const LOCK_KEY = 'knu1.lock' + (ME ? '@' + ME.path : '');
  const GKEY = 'knu1.guest' + (ME ? '@' + ME.path : '');   // 이 앱에 둘러보기로 들어왔음(비밀번호 해시 또는 '1')
  const GALL = 'knu1.guest';                               // 공통 비밀번호로 들어왔음 — 공통을 쓰는 다른 앱도 다시 묻지 않음
  const clearGuest = () => { store.del(GKEY); store.del(GALL); };
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  async function pwHash(pw, salt, iter) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: iter }, key, 256));
  }
  async function allLocks() {                    // { 'guest': {salt,hash,iter}, 'guest@2/quiz': {...}, … }
    const q = sb.from('docs').select('id,data').eq('collection', 'settings').eq('scope', '').like('id', 'guest%');
    const { data, error } = await withTimeout(q, 6000);
    if (error) throw error;
    const out = {};
    for (const r of data || []) { const d = r.data; if (d && d.hash && d.salt && (r.id === 'guest' || r.id.startsWith('guest@'))) out[r.id] = { salt: d.salt, hash: d.hash, iter: d.iter || 150000 }; }
    return out;
  }
  let lockMemo;
  async function guestLock(force) {              // 이 앱에서 물어볼 비밀번호 {salt, hash, iter, own} 또는 null(없음)
    if (lockMemo !== undefined && !force) return lockMemo;
    try {
      const L = await allLocks();
      lockMemo = LOCK_ID && L[LOCK_ID] ? Object.assign(L[LOCK_ID], { own: true }) : (ME && ME.open ? null : L.guest || null);   // 공유용(open) 앱은 공통 비밀번호를 안 따름
      if (lockMemo) store.set(LOCK_KEY, JSON.stringify(lockMemo)); else store.del(LOCK_KEY);
    } catch (e) {
      try { lockMemo = JSON.parse(store.get(LOCK_KEY) || 'null'); } catch (x) { lockMemo = null; }   // 연결이 안 되면 지난번에 본 것으로
    }
    return lockMemo;
  }
  async function setGuestLock(pw, id = 'guest') {  // 관리자: 정하기(pw) · 없애기(빈 값). id: 'guest'(공통) 또는 'guest@<앱>'
    if (!pw) {
      const { error } = await sb.from('docs').delete().eq('collection', 'settings').eq('scope', '').eq('id', id);
      if (error) throw error;
    } else {
      const salt = hex(crypto.getRandomValues(new Uint8Array(16))), iter = 150000;
      const data = { salt, iter, hash: await pwHash(pw, salt, iter) };
      const { error } = await sb.from('docs').upsert({ collection: 'settings', scope: '', id, data, updated_by: LOGIN, updated_at: new Date().toISOString() });
      if (error) throw error;
    }
    return guestLock(true);
  }
  /* 공유용(open) 앱: 들어올 때 이름(한글 2~4자)을 받아 관리자가 「앱 링크」에서 누가 쓰는지 본다(Supabase visits 표, 5_visits.sql).
     들어올 때마다 log_visit 로 확인: 차단된 이름(visit_blocks, 6_visit_blocks.sql)은 못 들어옴. 차단은 이름으로만(기기 X), hidden 은 목록에서만 숨김. 30분 안에 다시 연 것은 서버가 한 번으로 셈 */
  const ASK_NAME = !!(ME && ME.open);
  const NAME_KEY = 'knu1.name', DEV_KEY = 'knu1.device';
  const NAME_RE = /^[가-힣]{2,4}$/;
  const goodName = n => NAME_RE.test(String(n || '').trim());
  async function logVisit() {                       // → 'ok' | 'bad_name' | 'blocked' (연결이 안 되면 'ok')
    const name = (store.get(NAME_KEY) || '').trim(); if (!ASK_NAME) return 'ok';
    if (!goodName(name)) return 'bad_name';
    let dev = store.get(DEV_KEY);
    if (!dev) { dev = hex(crypto.getRandomValues(new Uint8Array(12))); store.set(DEV_KEY, dev); }
    try { const { data, error } = await withTimeout(sb.rpc('log_visit', { p_app: ME.path, p_device: dev, p_name: name }), 6000); return !error && data ? data : 'ok'; }
    catch (e) { return 'ok'; }
  }
  function blockedScreen() {
    show(`<p>이 링크로는 들어올 수 없습니다.</p><p style="margin-top:12px;font-size:13px">링크를 공유한 사람에게 물어봐 주세요.</p>`);
  }
  async function enterGuest() {
    if (ASK_NAME) {
      busy('확인하는 중…');
      const r = await logVisit();
      if (r === 'blocked') return blockedScreen();
      if (r === 'bad_name') { store.del(NAME_KEY); return loginScreen('이름을 한글로 다시 적어 주세요.', null); }
    }
    return enter({ guest: true });
  }
  async function guestStart() {                   // 「둘러보기」를 눌렀을 때: 비밀번호가 있으면 물어보고, 없으면 바로
    busy('여는 중…');
    const lock = await guestLock();
    const named = !ASK_NAME || goodName(store.get(NAME_KEY));
    if (!lock) { store.set(GKEY, '1'); if (!store.get(GALL)) store.set(GALL, '1'); return named ? enterGuest() : loginScreen(null, null); }
    if ((store.get(GKEY) === lock.hash || (!lock.own && store.get(GALL) === lock.hash)) && named) return enterGuest();
    store.del(GKEY);
    loginScreen(null, lock);
  }

  /* ── 공유용 계정 (apps.js 의 qacct) ── 이름 + 내 비밀번호로 들어오면 어느 기기에서든 풀이 기록이 이어진다.
     Supabase share_* 함수(7_share_accounts.sql). 처음 적은 이름이면 그 비밀번호로 계정이 생김. 링크 비밀번호(🔒)를 정했으면 그것도 물음 */
  const ACCT = !!(ME && ME.qacct);
  const ACCT_KEY = 'knu1.acct@' + (ME ? ME.path : '');
  let ACCT_ME = null;                                   // { name, token }
  const devId = () => { let dev = store.get(DEV_KEY); if (!dev) { dev = hex(crypto.getRandomValues(new Uint8Array(12))); store.set(DEV_KEY, dev); } return dev; };
  function acctLost() {
    store.del(ACCT_KEY);
    toast('로그인이 풀렸어요. 다시 로그인해 주세요', '로그인', () => location.replace(location.pathname));
  }
  function acctCollection() {
    const call = async (fn, args) => {
      const { data, error } = await sb.rpc(fn, Object.assign({ p_token: ACCT_ME.token }, args));
      if (error) {
        const x = new Error(error.message || 'error');
        x.code = /quota/.test(error.message || '') ? 'quota_exceeded' : /not_signed_in/.test(error.message || '') ? 'not_granted' : 'unknown';
        if (x.code === 'not_granted') acctLost();
        throw x;
      }
      return data;
    };
    const no = () => Promise.reject(Object.assign(new Error('acct'), { code: 'not_granted' }));
    return {
      onSnapshot(cb, err) { setTimeout(() => err && err(new Error('acct')), 0); return () => {}; },
      doc: id => ({
        get: async () => { const d = await call('share_get', { p_key: id }); return { id, exists: !!(d && d.exists), data: () => d && d.v }; },
        set: v => call('share_set', { p_key: id, p_val: v }),
        update: async v => { const d = await call('share_get', { p_key: id }); return call('share_set', { p_key: id, p_val: Object.assign({}, d && d.v, v) }); },
        delete: () => call('share_set', { p_key: id, p_val: null }),
      }),
      add: no,
    };
  }
  async function acctOut() {
    const t = ACCT_ME && ACCT_ME.token;
    store.del(ACCT_KEY);
    if (t) await withTimeout(sb.rpc('share_logout', { p_token: t }), 5000).catch(() => {});
    location.replace(location.pathname);
  }
  const lockOpen = lock => !lock || store.get(GKEY) === lock.hash || (!lock.own && store.get(GALL) === lock.hash);
  async function acctStart() {
    busy('여는 중…');
    const tok = store.get(ACCT_KEY);
    let lock = null; try { lock = await guestLock(); } catch (e) { lock = null; }
    if (tok && !lockOpen(lock)) return acctScreen(null, lock);   // 링크 비밀번호가 새로 생기거나 바뀌면 다시 묻는다
    if (tok) {
      try {
        const { data, error } = await withTimeout(sb.rpc('share_whoami', { p_token: tok, p_device: devId() }), 8000);
        if (!error && data && data.status === 'ok') { ACCT_ME = { name: data.name, token: tok }; store.set(NAME_KEY, data.name); return enter({ guest: true }); }
        if (!error) store.del(ACCT_KEY);                 // 오래됐거나 막힌 이름, 관리자가 비밀번호를 초기화함
      } catch (e) {                                      // 연결이 안 되면 지난번 이름으로 열고(이 기기 기록), 동기화는 다음에
        const nm = store.get(NAME_KEY);
        if (goodName(nm)) { ACCT_ME = { name: nm, token: tok }; return enter({ guest: true }); }
      }
    }
    acctScreen(null, lock);
  }
  async function acctScreen(note, lock) {
    const needLock = !lockOpen(lock);
    show(`<p>${note || h(ME.desc)}</p>
      <form id="f-ac" style="margin:0 0 10px">${nameField()}
        <label for="i-mypw" style="${LABEL}">내 비밀번호 (4자 이상)</label>
        <input id="i-mypw" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required minlength="4" maxlength="64" style="${FIELD}">
        ${needLock ? `<label for="i-pw" style="${LABEL}">링크 비밀번호</label>
        <input id="i-pw" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required style="${FIELD}">` : ''}
        <p class="err" id="e-ac" role="alert" style="margin:0 0 10px;font-size:14px" hidden></p>
        <button class="btn" id="b-ac" type="submit">들어가기</button>
      </form>
      <p style="margin-top:12px;font-size:13px">처음이면 적은 이름과 비밀번호로 계정이 만들어져요. 휴대폰·아이패드·노트북 어디서든 같은 이름과 비밀번호로 들어오면 풀이 기록·스크랩·메모가 이어집니다.</p>
      <p style="margin-top:6px;font-size:13px">적은 이름은 이 링크를 공유한 사람만 볼 수 있어요. 비밀번호를 잊으면 링크를 공유한 사람에게 초기화를 부탁해 주세요.</p>`);
    const f = document.getElementById('f-ac'), my = document.getElementById('i-mypw'), lp = document.getElementById('i-pw'),
      er = document.getElementById('e-ac'), bt = document.getElementById('b-ac');
    const nm = document.getElementById('i-name'); if (nm) nm.setAttribute('autocomplete', 'username');
    const fail = (t, el) => { bt.disabled = false; bt.textContent = '들어가기'; er.hidden = false; er.textContent = t; if (el) { el.value = ''; el.focus(); } };
    let tries = 0;
    f.onsubmit = async e => {
      e.preventDefault();
      if (!nameOk()) return;
      if (my.value.length < 4) return fail('비밀번호는 4자 이상으로 적어 주세요.', my);
      bt.disabled = true; bt.textContent = '확인 중…'; er.hidden = true;
      if (needLock) {
        let ok = false; try { ok = (await pwHash(lp.value, lock.salt, lock.iter)) === lock.hash; } catch (x) { ok = false; }
        if (!ok) { tries++; await new Promise(r => setTimeout(r, Math.min(4000, 400 * tries))); return fail('링크 비밀번호가 맞지 않습니다.', lp); }
        store.set(GKEY, lock.hash);
      }
      saveName();
      let r;
      try {
        const { data, error } = await withTimeout(sb.rpc('share_login', { p_app: ME.path, p_name: store.get(NAME_KEY), p_pw: my.value, p_device: devId() }), 12000);
        if (error) return fail(/function|schema cache|not find/i.test(error.message || '') ? '로그인을 준비하고 있어요. 잠시 뒤 다시 열어 주세요.' : '들어가지 못했어요: ' + error.message);
        r = data || {};
      } catch (x) { return fail('인터넷 연결을 확인해 주세요.'); }
      if (r.status === 'ok') { store.set(ACCT_KEY, r.token); ACCT_ME = { name: r.name, token: r.token }; return enter({ guest: true }); }
      if (r.status === 'blocked') return blockedScreen();
      if (r.status === 'bad_name') { const en = document.getElementById('e-name'); if (en) en.hidden = false; return fail('이름은 한글 2~4자로만 적어 주세요.'); }
      if (r.status === 'bad_pw') return fail('비밀번호는 4~64자로 적어 주세요.', my);
      if (r.status === 'locked') return fail('비밀번호를 여러 번 틀려서 10분 동안 이 이름으로 들어올 수 없어요.', my);
      if (r.status === 'wrong_pw') { tries++; await new Promise(res => setTimeout(res, Math.min(4000, 400 * tries)));
        return fail('이미 있는 이름이고 비밀번호가 맞지 않습니다. 처음 들어오는 거라면 다른 사람이 이 이름을 쓰고 있을 수 있어요.', my); }
      fail('들어가지 못했어요. 다시 시도해 주세요.');
    };
  }

  /* ── 화면 ── */
  async function login() {
    busy('GitHub 로 이동하는 중…');
    if (ME) store.set('knu1.return', location.origin + location.pathname); else store.del('knu1.return');
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'github',
      options: { scopes: 'repo read:user', redirectTo: HUB_URL },
    });
    if (error) show(`<p class="err">로그인을 시작하지 못했습니다: ${h(error.message)}</p>`);
  }
  async function signOut() {
    await sb.auth.signOut().catch(() => {});
    store.del(TOKEN_KEY);
    location.replace(location.pathname);
  }
  const GH_ICON = '<svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>';
  const FIELD = 'font:inherit;font-size:16px;width:100%;min-height:52px;box-sizing:border-box;padding:0 14px;border-radius:12px;border:1px solid var(--rule);background:var(--sheet);color:var(--ink);margin:0 0 10px';
  const LABEL = 'display:block;text-align:left;font-size:13px;color:var(--muted);margin:0 0 6px';
  const nameField = () => ASK_NAME ? `<label for="i-name" style="${LABEL}">이름 (실명, 한글)</label>
          <input id="i-name" type="text" maxlength="10" autocomplete="name" spellcheck="false" required value="${h(goodName(store.get(NAME_KEY)) ? store.get(NAME_KEY) : '')}" placeholder="예: 홍길동" style="${FIELD}">
          <p class="err" id="e-name" role="alert" style="margin:-4px 0 10px;font-size:14px" hidden>이름은 한글 2~4자로만 적어 주세요. 닉네임·영어·띄어쓰기는 안 됩니다.</p>` : '';
  const saveName = () => { const el = document.getElementById('i-name'); if (el) store.set(NAME_KEY, el.value.trim()); };
  const nameOk = () => { const el = document.getElementById('i-name'), er = document.getElementById('e-name'); if (!el) return true;
    const ok = goodName(el.value); if (er) er.hidden = ok; if (!ok) el.focus(); return ok; };
  async function loginScreen(note, lock) {
    if (lock === undefined) { busy('여는 중…'); lock = await guestLock(); }
    const intro = note ? `<p>${note}</p>` : `<p>${h(ME ? ME.desc : '시간표 · 강의계획서 · 수업 후기 · 기출 · 학습자료')}</p>`;
    if (ASK_NAME && !lock) {                     // 비밀번호 없는 공유 앱: 이름만 받고 들어감
      show(`${intro}
        <form id="f-nm" autocomplete="off" style="margin:0 0 10px">${nameField()}
          <button class="btn" type="submit">들어가기</button>
        </form>
        <p style="margin-top:12px;font-size:13px">적은 이름은 이 링크를 공유한 사람만 볼 수 있습니다.</p>`);
      document.getElementById('f-nm').onsubmit = e => { e.preventDefault(); if (!nameOk()) return; saveName(); enterGuest(); };
      return;
    }
    if (lock) {
      show(`${intro}
        <form id="f-pw" autocomplete="off" style="margin:0 0 10px">${nameField()}
          <label for="i-pw" style="${LABEL}">비밀번호</label>
          <input id="i-pw" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" required
            style="${FIELD}">
          <p class="err" id="e-pw" role="alert" style="margin:0 0 10px;font-size:14px" hidden></p>
          <button class="btn" id="b-pw" type="submit">들어가기</button>
        </form>
        ${ASK_NAME ? '<p style="margin-top:12px;font-size:13px">적은 이름은 이 링크를 공유한 사람만 볼 수 있습니다.</p>' : `<button class="btn ghost" id="b-login" type="button">${GH_ICON}회원은 GitHub로 로그인</button>
        <p style="margin-top:16px;font-size:13px">비밀번호로 들어가면 보기와 PDF 내려받기만 됩니다. 후기 쓰기·필기본 올리기·학습자료 만들기는 초대받은 회원이 GitHub로 로그인해야 합니다.</p>`}`);
      const f = document.getElementById('f-pw'), inp = document.getElementById('i-pw'), er = document.getElementById('e-pw'), bt = document.getElementById('b-pw');
      let tries = 0;
      f.onsubmit = async e => {
        e.preventDefault();
        if (!inp.value || (ASK_NAME && !nameOk())) return;
        bt.disabled = true; bt.textContent = '확인 중…'; er.hidden = true;
        let ok = false;
        try { ok = (await pwHash(inp.value, lock.salt, lock.iter)) === lock.hash; } catch (x) { ok = false; }
        if (ok) { store.set(GKEY, lock.hash); if (!lock.own) store.set(GALL, lock.hash); saveName(); return enterGuest(); }
        tries++;
        await new Promise(r => setTimeout(r, Math.min(4000, 400 * tries)));        // 틀릴수록 조금씩 기다리게
        bt.disabled = false; bt.textContent = '들어가기'; er.hidden = false; er.textContent = '비밀번호가 맞지 않습니다.';
        inp.value = ''; inp.focus();
      };
      const bl = document.getElementById('b-login'); if (bl) bl.onclick = () => { clearGuest(); login(); };
      return;
    }
    show(`${intro}
      <button class="btn" id="b-login" type="button">${GH_ICON}GitHub로 로그인</button>
      <button class="btn ghost" id="b-guest" type="button">로그인 없이 둘러보기</button>
      <p style="margin-top:16px;font-size:13px">둘러보기는 보기와 PDF 내려받기만 됩니다. 후기 쓰기·필기본 올리기·학습자료 만들기는 초대받은 회원이 GitHub로 로그인해야 합니다(저장소 권한을 요청합니다).</p>`);
    document.getElementById('b-login').onclick = () => { clearGuest(); login(); };
    document.getElementById('b-guest').onclick = guestStart;
  }

  function inject(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    document.getElementById('boot').remove();
    document.title = APP_NAME;
    for (const n of [...doc.head.childNodes]) {
      if (n.nodeName === 'STYLE' || n.nodeName === 'LINK') document.head.appendChild(document.importNode(n, true));
    }
    for (const n of [...doc.body.childNodes]) {
      if (n.nodeName === 'SCRIPT') {
        const s = document.createElement('script'); s.textContent = n.textContent;
        document.body.appendChild(s);                      // 차례대로 바로 실행됨
      } else if (n.nodeName === 'TITLE' || (n.nodeName === 'META' && /^claude:/.test(n.getAttribute('name') || ''))) {
        /* 건너뜀 */
      } else {
        document.body.appendChild(document.importNode(n, true));
      }
    }
  }

  async function withTimeout(p, ms) {
    return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { status: 0 })), ms))]);
  }

  /* ── 저장해 둔 앱 ── 열 때는 저장해 둔 것을 바로 보여 주고, 새 버전은 뒤에서 받아 「새로 고침」으로 알린다 */
  const C = { app: QUIZ ? (SHARE ? 'knu1.quizapp@' + ME.path : 'knu1.quizapp') : 'knu1.app', idx: 'knu1.idx', sha: QUIZ ? 'knu1.quizsha' : 'knu1.sha', me: 'knu1.me', checked: QUIZ ? 'knu1.quizchecked' : 'knu1.checked' };
  const readJSON = k => { try { return JSON.parse(store.get(k) || 'null'); } catch (e) { return null; } };

  function toast(text, label, act) {
    let t = document.querySelector('.knu1-toast');
    if (!t) {
      t = document.createElement('div'); t.className = 'knu1-toast'; t.setAttribute('role', 'status');
      t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 18px);z-index:70;display:flex;align-items:center;gap:12px;max-width:calc(100vw - 24px);padding:10px 10px 10px 16px;border-radius:14px;background:#1C2433;color:#fff;font:600 14.5px/1.4 "IBM Plex Sans KR","Apple SD Gothic Neo",sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.25)';
      document.body.appendChild(t);
    }
    t.innerHTML = `<span>${h(text)}</span>`;
    if (label) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
      b.style.cssText = 'font:inherit;border:0;border-radius:10px;padding:8px 14px;background:#7FA0CF;color:#0F1726;cursor:pointer;white-space:nowrap';
      b.onclick = act; t.appendChild(b);
    }
    const x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.textContent = '×';
    x.style.cssText = 'font:inherit;font-size:20px;line-height:1;border:0;background:none;color:#fff;opacity:.7;padding:4px 6px;cursor:pointer';
    x.onclick = () => t.remove(); t.appendChild(x);
  }

  async function download(guest, signal) {
    const [html, idx] = await Promise.all([
      raw(QUIZ ? '_자동관리/quiz/app.html' : APP_DIR + 'app.html', 'text', signal),
      NEED_IDX ? raw(APP_DIR + 'gichul_index.json', 'text', signal).then(t => (JSON.parse(t), t)).catch(() => null) : null,
    ]);
    store.set(C.app, html); if (idx) store.set(C.idx, idx);
    return { html, idx: idx || store.get(C.idx) };
  }

  let refreshing = false;
  async function refresh(guest) {                // 뒤에서 새 버전 확인 (로그인: 저장소 위치만 먼저 물어봐서 같으면 끝)
    if (refreshing) return; refreshing = true;
    try {
      const oldHtml = store.get(C.app), oldIdx = store.get(C.idx);
      let sha = null;
      if (!guest && !SHARE) {
        sha = String(await gh(`repos/${CFG.repo}/commits/main`, { accept: 'application/vnd.github.sha', as: 'text' })).trim();
        if (sha && sha === store.get(C.sha)) { store.set(C.checked, String(Date.now())); return; }
      }
      const got = await download(guest);
      if (sha) store.set(C.sha, sha);
      store.set(C.checked, String(Date.now()));
      if (got.html !== oldHtml || (NEED_IDX && got.idx && got.idx !== oldIdx)) toast('새 내용이 있어요', '새로 고침', () => location.reload());
    } catch (e) {
      if (!guest && e.status === 401) toast('GitHub 로그인이 만료됐어요', '다시 로그인', () => { store.del(TOKEN_KEY); store.del(C.me); login(); });
    } finally { refreshing = false; }
  }

  async function member() {                       // 회원인지 확인 → {login, role} 또는 null
    const who = await sb.rpc('my_login');
    const login = (who.data || '').toLowerCase();
    const { data: me, error } = await sb.from('members').select('login,role').eq('login', login).maybeSingle();
    if (error) throw error;
    return me ? { login, role: me.role } : { login, role: null };
  }
  function notMember(login) {
    store.del(C.me);
    show(`<p><b>${h(login || '이 계정')}</b> 은(는) 아직 회원이 아닙니다.</p><p>관리자에게 GitHub 아이디를 알려 주세요. 그동안은 둘러보기로 볼 수 있습니다.</p>
      <button class="btn" id="b-guest" type="button">둘러보기로 계속</button>
      <button class="btn ghost" id="b-out" type="button">다른 계정으로 로그인</button>`);
    document.getElementById('b-guest').onclick = async () => { await sb.auth.signOut().catch(() => {}); store.del(TOKEN_KEY); guestStart(); };
    document.getElementById('b-out').onclick = signOut;
  }

  async function main() {
    const q = new URLSearchParams(location.search);
    if (q.get('error_description')) { loginScreen(`<span class="err">${h(q.get('error_description'))}</span>`); history.replaceState(null, '', location.pathname + location.hash); return; }
    const { data: { session } } = await sb.auth.getSession();
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);
    if (!session) { store.del(C.me); if (ACCT) return acctStart(); if ((ME && ME.open) || store.get(GKEY) || store.get(GALL)) return guestStart(); loginScreen(); return; }
    if (session.provider_token) store.set(TOKEN_KEY, session.provider_token);
    const back = store.get('knu1.return');               // 기능별 앱에서 로그인했으면 그 앱으로 돌려보냄
    if (back) { store.del('knu1.return'); if (!ME && back !== location.origin + location.pathname) { location.replace(back); return; } }
    GH_TOKEN = store.get(TOKEN_KEY);
    if (!GH_TOKEN) { loginScreen('GitHub 연결을 다시 해 주세요.'); return; }

    const known = readJSON(C.me);
    if (known && known.role && store.get(C.app)) {
      // 빠른 길: 지난번 회원 정보로 바로 열고, 회원 확인은 뒤에서
      LOGIN = known.login; ROLE = known.role; clearGuest();
      enter({ guest: false });
      member().then(m => {
        if (!m.role) { store.del(C.me); toast('회원 정보가 바뀌었어요', '다시 열기', () => location.reload()); }
        else if (m.role !== known.role || m.login !== known.login) { store.set(C.me, JSON.stringify(m)); toast('권한이 바뀌었어요', '새로 고침', () => location.reload()); }
      }).catch(() => {});
      return;
    }
    busy('계정 확인 중…');
    const fetching = download(false).catch(e => e);      // 회원 확인과 동시에 앱도 받기
    let m;
    try { m = await member(); } catch (e) { show(`<p class="err">계정을 확인하지 못했습니다. 인터넷 연결을 확인해 주세요.</p><button class="btn" type="button" onclick="location.reload()">다시 시도</button>`); return; }
    if (!m.role) { notMember(m.login); return; }
    LOGIN = m.login; ROLE = m.role; store.set(C.me, JSON.stringify(m));
    clearGuest();
    return enter({ guest: false, fetching });
  }

  /* 앱 이름을 머리에, 허브에는 「앱 링크」(각 앱 주소 열기·복사) */
  function decorate() {
    const hdr = document.querySelector('header.top'); if (!hdr) return;
    const h1 = hdr.querySelector('h1'), eb = hdr.querySelector('.eyebrow');
    if (ME && h1) h1.textContent = ME.name;
    const list = !ME ? APPS : ME.hub ? APPS.filter(a => a.sem === ME.sem && a !== ME) : [];
    if (!list.length) return;
    const right = hdr.querySelector('.hd-right');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ax-acct knu1-linkbtn'; b.setAttribute('aria-label', '앱 링크');
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2"/></svg><span>앱 링크</span>';
    if (!document.getElementById('knu1-linkcss')) {
      const st = document.createElement('style'); st.id = 'knu1-linkcss';
      st.textContent = '.knu1-linkbtn{display:inline-flex;align-items:center;gap:6px}@media (max-width:640px){.knu1-linkbtn span{display:none}.knu1-linkbtn{padding:4px 9px}}';
      document.head.appendChild(st);
    }
    if (right) right.insertBefore(b, right.querySelector('.ax-acct')); else if (eb) eb.appendChild(b); else return;
    b.onclick = () => openLinks(list);
  }
  function openLinks(list) {
    let d = document.getElementById('knu1-links');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'knu1-links';
      d.style.cssText = 'width:min(460px,calc(100vw - 24px));max-height:calc(100dvh - 48px);padding:0;border:1px solid var(--rule,#D9DDE3);border-radius:16px;background:var(--sheet,#fff);color:var(--ink,#1C2433)';
      document.body.appendChild(d);
      d.addEventListener('click', async e => {
        if (e.target === d || e.target.closest('[data-x]')) return d.close();
        if (e.target.closest('[data-pw-save],[data-pw-off]')) return pwAct(d, !!e.target.closest('[data-pw-off]'));
        const ap = e.target.closest('[data-pw-app]'); if (ap) return appPwToggle(d, ap.dataset.pwApp);
        const vb = e.target.closest('[data-visits]'); if (vb) return visitsToggle(d, vb.dataset.visits);
        const kb = e.target.closest('[data-kick]'); if (kb) return visitKick(d, kb);
        const ub = e.target.closest('[data-unblock]'); if (ub) return visitUnblock(d, ub);
        const bh = e.target.closest('[data-bhide]'); if (bh) return visitHideBlock(d, bh);
        const ar = e.target.closest('[data-acreset]'); if (ar) return acctReset(d, ar);
        const as = e.target.closest('[data-apw-save],[data-apw-off]'); if (as) return appPwAct(d, as.dataset.path, !!as.dataset.apwOff);
        const c = e.target.closest('[data-copy]'); if (!c) return;
        const url = c.dataset.copy, name = c.dataset.name;
        if (navigator.share && matchMedia('(pointer:coarse)').matches) { navigator.share({ title: name, url }).catch(() => {}); return; }
        try { await navigator.clipboard.writeText(url); c.textContent = '복사됨'; setTimeout(() => c.textContent = '링크 복사', 1500); }
        catch (err) { prompt('이 주소를 복사해 주세요', url); }
      });
    }
    const groups = [[1, '1학기'], [2, '2학기'], [null, '공통']].map(([sem, label]) => [label, list.filter(a => (a.sem || null) === sem)]).filter(g => g[1].length);
    const share = !!navigator.share && matchMedia('(pointer:coarse)').matches;
    const btn = 'font:inherit;font-size:13px;font-weight:600;padding:6px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap;text-decoration:none';
    d.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;padding:16px 18px 6px"><strong style="font-size:17px">앱 링크</strong><button type="button" data-x aria-label="닫기" style="${btn};border:0;font-size:20px;padding:2px 8px">×</button></div>
      <p style="margin:0 18px 8px;font-size:13px;color:var(--muted,#5B6473);line-height:1.6">링크를 받은 사람은 그 앱 화면만 봐요. 홈 화면에 추가하면 앱마다 따로 열려요.</p>
      <div style="padding:0 18px 18px;overflow:auto"><div id="knu1-pw"></div>${groups.map(([label, items]) => `<p style="margin:14px 0 6px;font-size:12px;font-weight:700;color:var(--muted,#5B6473)">${h(label)}</p>` + items.map(a => `
        <div style="display:flex;align-items:center;gap:8px;padding:10px 0;border-top:1px solid var(--rule,#D9DDE3)">
          <div style="flex:1;min-width:0"><div style="font-weight:600">${h(a.name)}</div><div style="font-size:12.5px;color:var(--muted,#5B6473);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(appUrl(a).replace(/^https?:\/\//, ''))}</div></div>
          <a href="${h(appUrl(a))}" target="_blank" rel="noopener" style="${btn}">열기</a>
          <button type="button" data-copy="${h(appUrl(a))}" data-name="${h(a.name)}" style="${btn}">${share ? '공유' : '링크 복사'}</button>
          ${ROLE === 'owner' && a.open ? `<button type="button" data-visits="${h(a.path)}" aria-label="${h(a.name)} 사용자" title="이 링크로 들어온 사람" style="${btn}">👥</button>` : ''}
          ${ROLE === 'owner' ? `<button type="button" data-pw-app="${h(a.path)}" aria-label="${h(a.name)} 비밀번호" title="이 앱 비밀번호" style="${btn}">🔒</button>` : ''}
        </div>${ROLE === 'owner' && a.open ? `<div data-vbox="${h(a.path)}" hidden style="margin:0 0 10px;padding:10px 12px;border:1px solid var(--rule,#D9DDE3);border-radius:12px;font-size:13.5px"></div>` : ''}${ROLE === 'owner' ? `<div data-apw="${h(a.path)}" hidden style="margin:0 0 10px;padding:10px 12px;border:1px solid var(--rule,#D9DDE3);border-radius:12px"></div>` : ''}`).join('')).join('')}</div>`;
    d.showModal();
    if (ROLE === 'owner') { pwBox(d); appPwMarks(d); }
  }
  /* 관리자만: 공유용(open) 앱에 이름을 적고 들어온 사람 (👥 → 그 앱 줄 아래에 목록) */
  async function visitsToggle(d, path, keep) {
    const box = d.querySelector(`[data-vbox="${CSS.escape(path)}"]`); if (!box) return;
    if (!box.hidden && !keep) { box.hidden = true; return; }
    box.hidden = false; if (!keep) box.innerHTML = '<p style="margin:0;color:var(--muted,#5B6473)">불러오는 중…</p>';
    const [{ data, error }, bl] = await Promise.all([
      sb.from('visits').select('device,name,first_at,last_at,n').eq('app', path).order('last_at', { ascending: false }).limit(300),
      sb.from('visit_blocks').select('id,app,name,contains,device,note,created_at,hidden').in('app', [path, '*']).order('created_at', { ascending: false })]);
    if (error) { box.innerHTML = `<p class="err" style="margin:0">불러오지 못했어요: ${h(error.message)}</p>`; return; }
    const day = t => { const x = new Date(t); return `${x.getMonth() + 1}/${x.getDate()} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
    const people = new Set((data || []).map(r => r.name)).size;
    const sbtn = 'font:inherit;font-size:12px;font-weight:600;padding:3px 9px;border-radius:8px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap';
    const allBlocks = bl && !bl.error ? bl.data || [] : [], blocks = allBlocks.filter(b => !b.hidden), hiddenN = allBlocks.length - blocks.length;
    box.innerHTML = (!data || !data.length ? '<p style="margin:0;color:var(--muted,#5B6473)">아직 들어온 사람이 없어요.</p>'
      : `<div style="font-weight:600;margin:0 0 6px">들어온 사람 ${people}명 <span style="font-weight:500;color:var(--muted,#5B6473)">· 기기 ${data.length}대 · 최근 순</span></div>`
        + data.map(r => `<div style="display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid var(--rule,#D9DDE3)"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.name)}</b><span style="color:var(--muted,#5B6473);white-space:nowrap">${day(r.last_at)} · ${r.n}회 · 처음 ${day(r.first_at)}</span><button type="button" data-kick data-app="${h(path)}" data-name="${h(r.name)}" data-device="${h(r.device)}" style="${sbtn}">삭제</button></div>`).join('')
        + '<p style="margin:8px 0 0;font-size:12px;color:var(--muted,#5B6473)">기기마다 한 줄이에요. 같은 사람이 휴대폰·노트북으로 들어오면 두 줄이 되고, 30분 안에 다시 연 것은 한 번으로 셉니다. 「삭제」하면 그 이름으로는 다시 못 들어와요(다른 이름으로는 들어올 수 있어요).</p>')
      + (blocks.length ? `<div style="font-weight:600;margin:12px 0 6px">못 들어오는 이름 ${blocks.length}</div>`
        + blocks.map(b => `<div style="display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid var(--rule,#D9DDE3)"><span style="flex:1;min-width:0"><b>${h(b.name || '(기기만)')}</b>${b.contains ? ' <span style="color:var(--muted,#5B6473)">(이 글자가 들어간 이름 전부)</span>' : ''}${b.device ? ' <span style="color:var(--muted,#5B6473)">+ 그 기기</span>' : ''}${b.app === '*' ? ' <span style="color:var(--muted,#5B6473)">· 모든 공유 앱</span>' : ''}${b.note ? `<br><span style="font-size:12px;color:var(--muted,#5B6473)">${h(b.note)}</span>` : ''}</span><button type="button" data-unblock="${b.id}" data-app="${h(path)}" style="${sbtn}">풀기</button><button type="button" data-bhide="${b.id}" data-app="${h(path)}" style="${sbtn}">지우기</button></div>`).join('') : '')
      + (hiddenN ? `<p style="margin:8px 0 0;font-size:12px;color:var(--muted,#5B6473)">목록에서 지운 차단 ${hiddenN}개는 보이지 않지만 계속 막혀 있어요.</p>` : '');
    const ap = APPS.find(a => a.path === path);
    if (ap && ap.qacct) {                              // 이름+비밀번호 계정: 비밀번호 초기화
      const { data: ac, error: ae } = await sb.from('share_accounts').select('name,created_at,last_at').eq('app', path).order('last_at', { ascending: false }).limit(500);
      box.insertAdjacentHTML('beforeend', ae ? `<p class="err" style="margin:12px 0 0">계정 목록을 불러오지 못했어요: ${h(ae.message)}</p>`
        : `<div style="font-weight:600;margin:12px 0 6px">계정 ${(ac || []).length}개 <span style="font-weight:500;color:var(--muted,#5B6473)">· 최근 순</span></div>`
          + (ac || []).map(r => `<div style="display:flex;gap:8px;align-items:center;padding:5px 0;border-top:1px solid var(--rule,#D9DDE3)"><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${h(r.name)}</b><span style="color:var(--muted,#5B6473);white-space:nowrap">${day(r.last_at)} · 만든 날 ${day(r.created_at)}</span><button type="button" data-acreset data-app="${h(path)}" data-name="${h(r.name)}" style="${sbtn}">비밀번호 초기화</button></div>`).join('')
          + '<p style="margin:8px 0 0;font-size:12px;color:var(--muted,#5B6473)">「비밀번호 초기화」를 누르면 그 이름의 로그인이 모두 풀리고, 다음에 그 이름으로 들어올 때 적는 비밀번호가 새 비밀번호가 돼요. 풀이 기록은 그대로예요.</p>');
    }
  }
  async function acctReset(d, b) {
    const { app, name } = b.dataset;
    if (!confirm(`「${name}」의 비밀번호를 초기화할까요?\n다음에 이 이름으로 들어올 때 적는 비밀번호가 새 비밀번호가 돼요. 풀이 기록은 남아요.`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('share_reset_pw', { p_app: app, p_name: name });
    if (error) { b.disabled = false; return alert('초기화하지 못했어요: ' + error.message); }
    b.textContent = '초기화됨';
  }
  async function visitKick(d, b) {
    const { app, name } = b.dataset;
    if (!confirm(`「${name}」을(를) 목록에서 지우고, 이 이름으로는 다시 못 들어오게 할까요?
(기기는 막지 않아요. 실명으로 다시 들어올 수 있어요)`)) return;
    b.disabled = true;
    const ins = await sb.from('visit_blocks').insert({ app, name, note: '👥 에서 삭제' });
    if (ins.error) { b.disabled = false; return alert('차단하지 못했어요: ' + ins.error.message); }
    await sb.from('visits').delete().eq('app', app).eq('name', name);
    visitsToggle(d, app, true);
  }
  async function visitUnblock(d, b) {
    if (!confirm('차단을 풀까요? 그 이름으로 다시 들어올 수 있어요.')) return;
    const { error } = await sb.from('visit_blocks').delete().eq('id', +b.dataset.unblock);
    if (error) return alert('풀지 못했어요: ' + error.message);
    visitsToggle(d, b.dataset.app, true);
  }

  async function visitHideBlock(d, b) {           // 차단은 그대로 두고 목록에서만 안 보이게
    if (!confirm('이 이름을 차단 목록에서 지울까요? 보이지만 않을 뿐 계속 못 들어와요.')) return;
    const { error } = await sb.from('visit_blocks').update({ hidden: true }).eq('id', +b.dataset.bhide);
    if (error) return alert('지우지 못했어요: ' + error.message);
    visitsToggle(d, b.dataset.app, true);
  }

  /* 관리자만: 둘러보기 비밀번호 정하기 */
  async function pwBox(d, msg) {
    const box = d.querySelector('#knu1-pw'); if (!box) return;
    let lock = null; try { lock = (await allLocks()).guest || null; } catch (e) { lock = await guestLock(true); }
    const btn = 'font:inherit;font-size:13px;font-weight:600;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap';
    box.innerHTML = `<div style="margin:6px 0 4px;padding:12px 14px;border:1px solid var(--rule,#D9DDE3);border-radius:12px">
      <div style="font-weight:600">둘러보기 비밀번호 <span style="font-weight:500;color:var(--muted,#5B6473)">· ${lock ? '켜져 있음' : '없음 (누구나 둘러보기 가능)'}</span></div>
      <p style="margin:4px 0 10px;font-size:12.5px;color:var(--muted,#5B6473);line-height:1.6">로그인하지 않은 사람은 이 비밀번호를 넣어야 앱이 열려요. 따로 정하지 않은 앱 모두에 적용되고, 바꾸면 전에 들어왔던 사람도 다시 넣어야 해요. 앱마다 다르게 하려면 아래 앱 옆 🔒 를 누르세요.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="knu1-pw-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${lock ? '새 비밀번호' : '비밀번호 (6자 이상)'}" style="flex:1;min-width:140px;font:inherit;font-size:16px;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:var(--paper,#F5F6F4);color:inherit">
        <button type="button" data-pw-save style="${btn}">${lock ? '바꾸기' : '켜기'}</button>${lock ? `<button type="button" data-pw-off style="${btn}">없애기</button>` : ''}</div>
      <p id="knu1-pw-msg" role="status" style="margin:8px 0 0;font-size:12.5px;color:var(--muted,#5B6473)" ${msg ? '' : 'hidden'}>${h(msg || '')}</p></div>`;
  }
  async function pwAct(d, off) {
    const inp = d.querySelector('#knu1-pw-in'), m = d.querySelector('#knu1-pw-msg');
    const say = t => { m.hidden = false; m.textContent = t; };
    const pw = off ? '' : (inp.value || '').trim();
    if (!off && pw.length < 6) return say('6자 이상으로 정해 주세요.');
    if (off && !confirm('비밀번호를 없애면 링크만 있으면 누구나 둘러볼 수 있어요. 없앨까요?')) return;
    say('저장하는 중…');
    try { await setGuestLock(pw); pwBox(d, off ? '비밀번호를 없앴어요.' : '저장했어요. 이제 이 비밀번호를 알려 준 사람만 둘러볼 수 있어요.'); }
    catch (e) { say('저장하지 못했어요: ' + (e.message || e)); }
  }

  /* 관리자만: 앱마다 따로 비밀번호 (🔒 → 그 앱 줄 아래에 칸이 열림) */
  async function appPwMarks(d) {
    let L = {}; try { L = await allLocks(); } catch (e) { return null; }
    d.querySelectorAll('[data-pw-app]').forEach(b => {
      const own = !!L['guest@' + b.dataset.pwApp];
      b.textContent = own ? '🔒 따로' : '🔒'; b.title = own ? '이 앱만의 비밀번호가 있어요' : (L.guest ? '공통 비밀번호를 따라요' : '비밀번호 없음');
    });
    return L;
  }
  async function appPwToggle(d, path, msg) {
    const box = d.querySelector(`[data-apw="${CSS.escape(path)}"]`); if (!box) return;
    if (!msg && !box.hidden) { box.hidden = true; return; }
    d.querySelectorAll('[data-apw]').forEach(x => { if (x !== box) x.hidden = true; });
    box.hidden = false; box.innerHTML = '<p style="margin:0;font-size:12.5px;color:var(--muted,#5B6473)">불러오는 중…</p>';
    const L = await appPwMarks(d);
    if (!L) { box.innerHTML = '<p style="margin:0;font-size:12.5px" class="err">비밀번호 정보를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</p>'; return; }
    const own = !!L['guest@' + path], a = APPS.find(x => x.path === path);
    const btn = 'font:inherit;font-size:13px;font-weight:600;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:transparent;color:inherit;cursor:pointer;white-space:nowrap';
    const now = own ? '이 앱만의 비밀번호가 있어요' : L.guest ? '지금은 공통 비밀번호를 따라요' : '지금은 비밀번호가 없어요 (공통도 없음)';
    box.innerHTML = `<div style="font-weight:600;font-size:14px">${h(a ? a.name : path)} 비밀번호 <span style="font-weight:500;color:var(--muted,#5B6473)">· ${now}</span></div>
      <p style="margin:4px 0 8px;font-size:12.5px;color:var(--muted,#5B6473);line-height:1.6">여기서 정하면 이 앱 링크로 들어오는 사람은 이 비밀번호를 넣어야 해요(공통 비밀번호로는 안 열려요). ${a && a.hub ? '이 허브에서 보이는 화면 모두에 적용돼요.' : '허브(전체·학기)에도 같이 보이는 화면이면, 허브로 들어온 사람은 허브 비밀번호를 따라요.'}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><input data-apw-in type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${own ? '새 비밀번호' : '이 앱 비밀번호 (6자 이상)'}" style="flex:1;min-width:140px;font:inherit;font-size:16px;padding:8px 12px;border-radius:10px;border:1px solid var(--rule,#D9DDE3);background:var(--paper,#F5F6F4);color:inherit">
        <button type="button" data-apw-save="1" data-path="${h(path)}" style="${btn}">${own ? '바꾸기' : '따로 정하기'}</button>${own ? `<button type="button" data-apw-off="1" data-path="${h(path)}" style="${btn}">공통으로 되돌리기</button>` : ''}</div>
      <p data-apw-msg role="status" style="margin:8px 0 0;font-size:12.5px;color:var(--muted,#5B6473)" ${msg ? '' : 'hidden'}>${h(msg || '')}</p>`;
  }
  async function appPwAct(d, path, off) {
    const box = d.querySelector(`[data-apw="${CSS.escape(path)}"]`); if (!box) return;
    const inp = box.querySelector('[data-apw-in]'), m = box.querySelector('[data-apw-msg]');
    const say = t => { m.hidden = false; m.textContent = t; };
    const pw = off ? '' : (inp.value || '').trim();
    if (!off && pw.length < 6) return say('6자 이상으로 정해 주세요.');
    say('저장하는 중…');
    try { await setGuestLock(pw, 'guest@' + path); appPwToggle(d, path, off ? '공통 비밀번호를 따르게 했어요.' : '저장했어요. 이 앱 링크는 이제 이 비밀번호로만 둘러볼 수 있어요.'); }
    catch (e) { say('저장하지 못했어요: ' + (e.message || e)); }
  }

  async function enter({ guest, fetching }) {
    if (guest) { raw = SHARE ? rawShare : rawPublic; LOGIN = ''; ROLE = 'guest'; }
    let html = store.get(C.app), idx = store.get(C.idx), fresh = false;
    if (!html || fetching || (NEED_IDX && !idx)) {
      busy('불러오는 중…');
      try {
        const got = await withTimeout(fetching ? fetching.then(r => { if (r instanceof Error) throw r; return r; }) : download(guest), 15000);
        html = got.html; idx = got.idx; fresh = true; store.set(C.checked, String(Date.now()));
      } catch (e) {
        // GitHub 로그인이 끊김(다른 기기에서 여러 번 로그인하면 예전 것이 끊긴다) → 예전 화면으로 열면 올리기가 전부 실패하므로 다시 로그인부터
        if (!guest && e.status === 401) { store.del(TOKEN_KEY); store.del(C.me); loginScreen('<span class="err">GitHub 로그인이 만료됐습니다. 다시 로그인해 주세요.</span>'); return; }
        html = store.get(C.app); idx = store.get(C.idx);
        if (!html) {
          const why = guest ? (e.status === 404 ? '앱 파일을 찾지 못했습니다. 잠시 뒤 다시 열어 주세요.' : '인터넷 연결을 확인해 주세요.')
                    : e.status === 404 ? '저장소 초대를 아직 수락하지 않았거나, 앱 파일이 저장소에 없습니다. GitHub 메일함에서 초대를 수락해 주세요.'
                    : (e.status === 401 || e.status === 403) ? 'GitHub 권한이 만료됐습니다. 다시 로그인해 주세요.'
                    : '인터넷 연결을 확인해 주세요.';
          show(`<p class="err">${h(why)}</p><button class="btn" id="b-re" type="button">다시 시도</button><button class="btn ghost" id="b-out" type="button">${guest ? '로그인 화면으로' : '로그아웃'}</button>`);
          document.getElementById('b-re').onclick = () => location.reload();
          document.getElementById('b-out').onclick = () => { clearGuest(); signOut(); }; return;
        }
      }
    }
    let idxObj; try { idxObj = idx ? JSON.parse(idx) : undefined; } catch (e) { idxObj = undefined; }

    const DB = makeDB(guest);
    const USER = { canEdit: async () => ROLE === 'owner' || ROLE === 'editor', id: async () => LOGIN || 'guest' };
    window.GICHUL_LIVE = idxObj;
    window.APP = {
      sb, gh, raw, repo: CFG.repo, login: LOGIN, role: ROLE,
      isOwner: !guest && LOGIN === String(CFG.owner).toLowerCase(), signOut, guest,
      acct: guest && ACCT_ME ? { name: ACCT_ME.name } : null, acctOut,
      signIn: () => { clearGuest(); login(); },
    };
    window.claude = { use: async name => name === 'db' ? DB : name === 'user' ? USER : null };
    window.APP_ONLY = ME ? ME.views.slice() : null;
    window.APP_QUIZ = ME && ME.qsubj ? { subj: ME.qsubj, exams: ME.qexams ? ME.qexams.split(/\s+/) : null, lecs: ME.qlecs || '', title: ME.qtitle || '', desc: ME.desc || '', art: ME.qart || '', opts: ME.qopts || '', path: ME.path } : null;
    window.APP_SEM = ME && ME.sem || null;
    window.APP_OPEN_VIEW = view => {                    // 다른 앱 화면으로 가는 링크: 같은 학기 앱 → 학기 허브 → 전체 허브 순으로 새 창
      const v = /^(timetable|prof|sem1p|sem1|gichul|knuts|tools|quiz)$/.test(view) ? view : 'syl';
      const has = a => a.views.includes(v);
      const a = APPS.find(x => !x.hub && has(x) && (!ME.sem || !x.sem || x.sem === ME.sem)) || APPS.find(x => !x.hub && has(x)) || APPS.find(x => x.hub && has(x));
      window.open(a ? appUrl(a) : HUB_URL + '#' + view, '_blank', 'noopener');
    };
    inject(html);
    decorate();
    // 새 버전 확인: 저장해 둔 것으로 열었으면 지금, 그 뒤엔 앱으로 돌아올 때 30분마다
    const later = () => { if (!document.hidden && Date.now() - (+store.get(C.checked) || 0) > 30 * 60000) refresh(guest); };
    if (!fresh) setTimeout(() => refresh(guest), 1200);
    document.addEventListener('visibilitychange', later);
  }
  main().catch(e => { console.error(e); show(`<p class="err">문제가 생겼습니다: ${h(e.message)}</p><button class="btn" type="button" onclick="location.reload()">다시 시도</button>`); });
})();
