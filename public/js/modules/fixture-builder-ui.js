/**
 * TAKTLUX — Custom Fixture Builder, Open Fixture Library Online Search & Local File Importer (.json / .qxf)
 */

import {
  CHANNEL_ROLES,
  BUILDER_TEMPLATES,
  profileChannelCount,
  slugifyId,
  parseOflFixture,
  parseQxfFixture,
} from '../fixture-library.js';

export function initFixtureBuilderUI({
  builderDialog,
  getProfileMap,
  getCustomProfiles,
  fetchProfiles,
  renderUnifiedDmxList,
  renderFixtureInspector,
  addFixtureFromProfile,
  showToast,
}) {
  let builderChannels = [
    { role: 'pan' },
    { role: 'tilt' },
    { role: 'dimmer' },
    { role: 'strobe' },
    { role: 'r' },
    { role: 'g' },
    { role: 'b' },
    { role: 'w' },
  ];
  let parsedImportData = null;
  let oflOnlineLoaded = false;
  let oflOnlineSearchTimer = null;
  let oflOnlineAbort = null;
  let oflSelectedKey = null;

  const bldTabCustom = document.getElementById('bldTabCustom');
  const bldTabOflOnline = document.getElementById('bldTabOflOnline');
  const bldTabImport = document.getElementById('bldTabImport');
  const bldPaneCustom = document.getElementById('bldPaneCustom');
  const bldPaneOflOnline = document.getElementById('bldPaneOflOnline');
  const bldPaneImport = document.getElementById('bldPaneImport');

  function setBuilderTab(tab = 'custom') {
    const mode = tab === 'ofl' ? 'ofl' : tab === 'import' ? 'import' : 'custom';
    bldTabCustom.classList.toggle('btn-active', mode === 'custom');
    bldTabOflOnline.classList.toggle('btn-active', mode === 'ofl');
    bldTabImport.classList.toggle('btn-active', mode === 'import');
    bldPaneCustom.hidden = mode !== 'custom';
    bldPaneOflOnline.hidden = mode !== 'ofl';
    bldPaneImport.hidden = mode !== 'import';
    const parsedBox = document.getElementById('oflParsedBox');
    if (parsedBox) {
      parsedBox.hidden = mode === 'custom' || !parsedImportData;
    }
    if (mode === 'ofl') {
      ensureOflOnlineLoaded();
      requestAnimationFrame(() => document.getElementById('oflOnlineSearch')?.focus());
    }
  }

  function populateBuilderSources() {
    const sel = document.getElementById('bldLoadSource');
    if (!sel) return;
    sel.innerHTML = '';

    const tplGrp = document.createElement('optgroup');
    tplGrp.label = 'Schnell-Vorlagen';
    for (const tpl of BUILDER_TEMPLATES) {
      const opt = document.createElement('option');
      opt.value = `tpl:${tpl.id}`;
      opt.textContent = `${tpl.name}`;
      tplGrp.appendChild(opt);
    }
    sel.appendChild(tplGrp);

    const profs = Object.values(getProfileMap()).sort((a, b) => {
      if (Boolean(a.builtin) !== Boolean(b.builtin)) return a.builtin ? 1 : -1;
      return `${a.manufacturer || ''} ${a.name || ''}`.localeCompare(`${b.manufacturer || ''} ${b.name || ''}`);
    });
    const profGrp = document.createElement('optgroup');
    profGrp.label = 'Bestehendes Profil klonen / bearbeiten';
    for (const p of profs) {
      const opt = document.createElement('option');
      opt.value = `prof:${p.id}`;
      opt.textContent = `${p.manufacturer ? p.manufacturer + ' — ' : ''}${p.name} (${profileChannelCount(p)}ch)`;
      profGrp.appendChild(opt);
    }
    sel.appendChild(profGrp);
  }

  function loadProfileIntoBuilder(prof) {
    if (!prof) return;
    document.getElementById('bldManuf').value = prof.manufacturer && prof.manufacturer !== 'Template' ? prof.manufacturer : 'Custom';
    const cleanName = String(prof.name || '').replace(/\s*\(\d+ch\)\s*$/i, '').trim();
    document.getElementById('bldName').value = prof.builtin ? `${cleanName} Custom` : cleanName;
    document.getElementById('bldCategory').value = prof.category || 'wash';
    document.getElementById('bldVisualType').value = String(Number.isFinite(prof.visualType) ? prof.visualType : 1);
    builderChannels = (Array.isArray(prof.channels) && prof.channels.length)
      ? prof.channels.map(c => ({ ...c }))
      : [{ role: 'dimmer' }];
    renderBuilderChannels();
  }

  function renderBuilderChannels() {
    const list = document.getElementById('bldChannelsList');
    const countBadge = document.getElementById('bldChCountBadge');
    if (countBadge) countBadge.textContent = `${builderChannels.length} ch`;
    list.innerHTML = '';
    builderChannels.forEach((ch, idx) => {
      const row = document.createElement('div');
      row.className = 'builder-ch-row';

      const num = document.createElement('span');
      num.className = 'builder-ch-num';
      num.textContent = `Ch ${String(idx + 1).padStart(2, '0')}`;

      const roleSel = document.createElement('select');
      CHANNEL_ROLES.forEach(r => {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = r.label;
        roleSel.appendChild(opt);
      });
      roleSel.value = ch.role;
      roleSel.addEventListener('change', () => {
        ch.role = roleSel.value;
        renderBuilderChannels();
      });

      const extraInp = document.createElement('input');
      extraInp.type = 'number';
      if (ch.role === 'fixed') {
        extraInp.min = 0; extraInp.max = 255;
        extraInp.value = ch.value ?? 0;
        extraInp.title = 'Fixer DMX-Wert (0–255)';
        extraInp.addEventListener('input', () => { ch.value = Number(extraInp.value) || 0; });
      } else if (ch.role.startsWith('seg_')) {
        extraInp.min = 1; extraInp.max = 8;
        extraInp.value = (ch.segment ?? 0) + 1;
        extraInp.title = 'Segment 1–8';
        extraInp.addEventListener('input', () => { ch.segment = Math.max(0, Math.min(7, (Number(extraInp.value) || 1) - 1)); });
      } else {
        extraInp.disabled = true;
        extraInp.placeholder = '—';
      }

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn-sm';
      upBtn.textContent = '↑';
      upBtn.title = 'Kanal nach oben';
      upBtn.disabled = idx === 0;
      upBtn.addEventListener('click', () => {
        if (idx <= 0) return;
        [builderChannels[idx - 1], builderChannels[idx]] = [builderChannels[idx], builderChannels[idx - 1]];
        renderBuilderChannels();
      });

      const dnBtn = document.createElement('button');
      dnBtn.type = 'button';
      dnBtn.className = 'btn-sm';
      dnBtn.textContent = '↓';
      dnBtn.title = 'Kanal nach unten';
      dnBtn.disabled = idx === builderChannels.length - 1;
      dnBtn.addEventListener('click', () => {
        if (idx >= builderChannels.length - 1) return;
        [builderChannels[idx + 1], builderChannels[idx]] = [builderChannels[idx], builderChannels[idx + 1]];
        renderBuilderChannels();
      });

      const dupBtn = document.createElement('button');
      dupBtn.type = 'button';
      dupBtn.className = 'btn-sm';
      dupBtn.textContent = '+';
      dupBtn.title = 'Kanal duplizieren';
      dupBtn.addEventListener('click', () => {
        if (builderChannels.length >= 64) return;
        builderChannels.splice(idx + 1, 0, { ...ch });
        renderBuilderChannels();
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-sm';
      delBtn.textContent = '×';
      delBtn.title = 'Kanal entfernen';
      delBtn.addEventListener('click', () => {
        if (builderChannels.length <= 1) return;
        builderChannels.splice(idx, 1);
        renderBuilderChannels();
      });

      row.append(num, roleSel, extraInp, upBtn, dnBtn, dupBtn, delBtn);
      list.appendChild(row);
    });
  }

  function buildCustomProfileObj() {
    const manufacturer = document.getElementById('bldManuf').value.trim() || 'Custom';
    const name = document.getElementById('bldName').value.trim() || `Custom ${builderChannels.length}ch`;
    const category = document.getElementById('bldCategory').value;
    const visualType = Number(document.getElementById('bldVisualType').value) || 0;
    return {
      id: `custom-${slugifyId(manufacturer)}-${slugifyId(name)}-${builderChannels.length}ch`,
      manufacturer,
      name: `${name} (${builderChannels.length}ch)`,
      category,
      visualType,
      source: 'custom',
      channels: builderChannels.map(c => ({
        role: c.role,
        ...(c.role === 'fixed' ? { value: Number(c.value) || 0 } : {}),
        ...(c.role.startsWith('seg_') ? { segment: Number(c.segment) || 0 } : {}),
      })),
    };
  }

  async function saveProfileToServer(profile) {
    const res = await fetch('/api/fixtures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile }),
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Speichern fehlgeschlagen');
    await fetchProfiles();
    renderCustomProfilesList();
    renderUnifiedDmxList();
    renderFixtureInspector();
    return json.profile;
  }

  function renderOflModePreview(modeIdx) {
    const prev = document.getElementById('oflChannelPreview');
    prev.innerHTML = '';
    const mode = parsedImportData?.modes?.[modeIdx];
    if (!mode) return;
    mode.profile.channels.forEach((ch, idx) => {
      const row = document.createElement('div');
      const roleInfo = CHANNEL_ROLES.find(r => r.id === ch.role);
      const extra = ch.role === 'fixed' ? ` = ${ch.value ?? 0}` : ch.segment !== undefined ? ` #${ch.segment + 1}` : '';
      row.textContent = `Ch ${String(idx + 1).padStart(2, '0')}: ${roleInfo ? roleInfo.label : ch.role}${extra}`;
      prev.appendChild(row);
    });
  }

  function showParsedImport(parsed) {
    parsedImportData = parsed;
    document.getElementById('oflFixtureTitle').textContent = `${parsed.manufacturer} — ${parsed.name}`;
    const modeSel = document.getElementById('oflModeSelect');
    modeSel.innerHTML = '';
    parsed.modes.forEach((m, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `${m.name} (${m.channelCount}ch)`;
      modeSel.appendChild(opt);
    });
    renderOflModePreview(0);
    document.getElementById('oflParsedBox').hidden = false;
  }

  function populateOflManufacturers(list = []) {
    const sel = document.getElementById('oflOnlineMfr');
    if (!sel || sel.options.length > 1) return;
    const current = sel.value;
    for (const m of list) {
      const opt = document.createElement('option');
      opt.value = m.key;
      opt.textContent = `${m.name} (${m.count})`;
      sel.appendChild(opt);
    }
    sel.value = current;
  }

  async function loadOflOnlineFixture(key, btnEl = null) {
    const statusEl = document.getElementById('oflOnlineStatus');
    oflSelectedKey = key;
    document.querySelectorAll('#oflOnlineResults .ofl-result-btn').forEach(b => b.classList.toggle('active', b === btnEl));
    if (statusEl) statusEl.textContent = `Lade DMX-Modi für ${key}...`;
    try {
      const res = await fetch(`/api/ofl/fixture?key=${encodeURIComponent(key)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const parsed = parseOflFixture(data.ofl);
      showParsedImport(parsed);
      if (statusEl) statusEl.textContent = `Geladen: ${parsed.manufacturer} — ${parsed.name} (${parsed.modes.length} Modus/Modi)`;
    } catch (err) {
      if (statusEl) statusEl.textContent = `Fehler beim Laden: ${err.message}`;
      showToast(`OFL-Ladefehler: ${err.message}`);
    }
  }

  async function runOflOnlineSearch(forceRefresh = false) {
    const q = (document.getElementById('oflOnlineSearch')?.value || '').trim();
    const mfr = document.getElementById('oflOnlineMfr')?.value || '';
    const statusEl = document.getElementById('oflOnlineStatus');
    const listEl = document.getElementById('oflOnlineResults');
    if (!statusEl || !listEl) return;

    if (oflOnlineAbort) oflOnlineAbort.abort();
    oflOnlineAbort = new AbortController();
    statusEl.textContent = forceRefresh
      ? 'Aktualisiere Katalog von Open Fixture Library (GitHub)...'
      : 'Suche in Open Fixture Library...';

    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (mfr) params.set('mfr', mfr);
      if (forceRefresh) params.set('refresh', '1');
      const res = await fetch(`/api/ofl/search?${params.toString()}`, { signal: oflOnlineAbort.signal });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      oflOnlineLoaded = true;
      populateOflManufacturers(data.manufacturers || []);

      const staleNote = data.stale ? ' (Offline-Cache)' : '';
      statusEl.textContent = q || mfr
        ? `${data.totalMatches} Treffer von ${data.totalFixtures} OFL-Geräten${staleNote}${data.totalMatches > data.results.length ? ` (erste ${data.results.length} angezeigt)` : ''}`
        : `${data.totalFixtures} Geräte in Open Fixture Library bereit${staleNote} — tippe zum Filtern`;

      listEl.innerHTML = '';
      if (!data.results.length) {
        const empty = document.createElement('div');
        empty.className = 'muted-copy';
        empty.style.padding = '8px';
        empty.textContent = 'Keine passenden OFL-Geräte gefunden.';
        listEl.appendChild(empty);
        return;
      }

      for (const item of data.results) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ofl-result-btn' + (item.key === oflSelectedKey ? ' active' : '');
        btn.setAttribute('role', 'listitem');
        const nameSpan = document.createElement('span');
        nameSpan.textContent = item.name;
        const mfrSpan = document.createElement('span');
        mfrSpan.className = 'ofl-result-mfr';
        mfrSpan.textContent = item.manufacturerName;
        btn.append(nameSpan, mfrSpan);
        btn.addEventListener('click', () => loadOflOnlineFixture(item.key, btn));
        listEl.appendChild(btn);
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      statusEl.textContent = `Fehler: ${err.message}`;
    }
  }

  function ensureOflOnlineLoaded() {
    if (!oflOnlineLoaded) runOflOnlineSearch(false);
  }

  function renderCustomProfilesList() {
    const box = document.getElementById('customProfilesList');
    box.innerHTML = '';
    const list = Object.values(getCustomProfiles());
    if (!list.length) {
      box.innerHTML = '<span style="font-size:12px;color:var(--text-muted)">Noch keine eigenen/importierten Profile gespeichert.</span>';
      return;
    }
    for (const p of list) {
      const chip = document.createElement('span');
      chip.className = 'row-inline';
      chip.style.cssText = 'background:var(--bg-0);border:1px solid var(--border);border-radius:6px;padding:3px 8px;font-size:12px';
      const lbl = document.createElement('span');
      lbl.textContent = `${p.name} (${profileChannelCount(p)}ch)`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-sm';
      del.textContent = '×';
      del.addEventListener('click', async () => {
        await fetch(`/api/fixtures/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
        await fetchProfiles();
        renderCustomProfilesList();
        renderUnifiedDmxList();
        showToast(`Profil „${p.name}“ gelöscht`);
      });
      chip.append(lbl, del);
      box.appendChild(chip);
    }
  }

  function openFixtureBuilder(tab = 'custom', preloadProfile = null, initialOflQuery = null) {
    populateBuilderSources();
    if (preloadProfile) loadProfileIntoBuilder(preloadProfile);
    if (typeof initialOflQuery === 'string') {
      const inp = document.getElementById('oflOnlineSearch');
      if (inp) inp.value = initialOflQuery;
      oflOnlineLoaded = false;
    }
    setBuilderTab(tab);
    renderBuilderChannels();
    renderCustomProfilesList();
    builderDialog.showModal();
  }

  // Event bindings
  bldTabCustom?.addEventListener('click', () => setBuilderTab('custom'));
  bldTabOflOnline?.addEventListener('click', () => setBuilderTab('ofl'));
  bldTabImport?.addEventListener('click', () => setBuilderTab('import'));

  document.getElementById('bldLoadBtn')?.addEventListener('click', () => {
    const val = document.getElementById('bldLoadSource').value;
    if (val.startsWith('tpl:')) {
      const tpl = BUILDER_TEMPLATES.find(t => t.id === val.slice(4));
      if (tpl) { loadProfileIntoBuilder(tpl); showToast(`Vorlage geladen: ${tpl.name}`); }
    } else if (val.startsWith('prof:')) {
      const prof = getProfileMap()[val.slice(5)];
      if (prof) { loadProfileIntoBuilder(prof); showToast(`Profil in Editor geladen: ${prof.name}`); }
    }
  });

  document.getElementById('bldAddChBtn')?.addEventListener('click', () => {
    if (builderChannels.length >= 64) return;
    builderChannels.push({ role: 'dimmer' });
    renderBuilderChannels();
  });
  document.getElementById('bldBlockPt16Btn')?.addEventListener('click', () => {
    if (builderChannels.length + 4 > 64) return;
    builderChannels.push({ role: 'pan' }, { role: 'pan_fine' }, { role: 'tilt' }, { role: 'tilt_fine' });
    renderBuilderChannels();
  });
  document.getElementById('bldBlockRgbwBtn')?.addEventListener('click', () => {
    if (builderChannels.length + 4 > 64) return;
    builderChannels.push({ role: 'r' }, { role: 'g' }, { role: 'b' }, { role: 'w' });
    renderBuilderChannels();
  });
  document.getElementById('bldBlockSeg4Btn')?.addEventListener('click', () => {
    if (builderChannels.length + 12 > 64) return;
    for (let s = 0; s < 4; s++) {
      builderChannels.push({ role: 'seg_r', segment: s }, { role: 'seg_g', segment: s }, { role: 'seg_b', segment: s });
    }
    renderBuilderChannels();
  });
  document.getElementById('bldClearChBtn')?.addEventListener('click', () => {
    builderChannels = [{ role: 'dimmer' }];
    renderBuilderChannels();
  });
  document.getElementById('bldSaveBtn')?.addEventListener('click', async () => {
    try {
      const prof = await saveProfileToServer(buildCustomProfileObj());
      showToast(`Profil gespeichert: ${prof.name}`);
    } catch (err) {
      showToast(`Fehler: ${err.message}`);
    }
  });
  document.getElementById('bldExportJsonBtn')?.addEventListener('click', () => {
    const prof = buildCustomProfileObj();
    const blob = new Blob([JSON.stringify(prof, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${prof.id}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast(`${prof.id}.json heruntergeladen (bereit für fixtures/ PR)`);
  });

  document.getElementById('oflOnlineSearch')?.addEventListener('input', () => {
    clearTimeout(oflOnlineSearchTimer);
    oflOnlineSearchTimer = setTimeout(() => runOflOnlineSearch(false), 180);
  });
  document.getElementById('oflOnlineMfr')?.addEventListener('change', () => runOflOnlineSearch(false));
  document.getElementById('oflOnlineRefreshBtn')?.addEventListener('click', () => runOflOnlineSearch(true));
  document.getElementById('oflFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = (file.name.toLowerCase().endsWith('.qxf') || text.trim().startsWith('<'))
        ? parseQxfFixture(text)
        : parseOflFixture(JSON.parse(text));
      showParsedImport(parsed);
    } catch (err) {
      showToast(`Import-Fehler: ${err.message}`);
      document.getElementById('oflParsedBox').hidden = true;
    }
  });
  document.getElementById('oflModeSelect')?.addEventListener('change', (e) => {
    renderOflModePreview(Number(e.target.value) || 0);
  });
  document.getElementById('oflEditInBuilderBtn')?.addEventListener('click', () => {
    const idx = Number(document.getElementById('oflModeSelect').value) || 0;
    const mode = parsedImportData?.modes?.[idx];
    if (!mode) return;
    loadProfileIntoBuilder(mode.profile);
    setBuilderTab('custom');
    showToast(`Importierten Modus im Kanal-Editor geöffnet: ${mode.name}`);
  });
  document.getElementById('oflConfirmImportBtn')?.addEventListener('click', async () => {
    const idx = Number(document.getElementById('oflModeSelect').value) || 0;
    const mode = parsedImportData?.modes?.[idx];
    if (!mode) return;
    try {
      const prof = await saveProfileToServer(mode.profile);
      showToast(`Profil gespeichert: ${prof.name}`);
    } catch (err) {
      showToast(`Fehler: ${err.message}`);
    }
  });
  document.getElementById('oflImportAndAddBtn')?.addEventListener('click', async () => {
    const idx = Number(document.getElementById('oflModeSelect').value) || 0;
    const mode = parsedImportData?.modes?.[idx];
    if (!mode) return;
    try {
      const prof = await saveProfileToServer(mode.profile);
      addFixtureFromProfile(prof.id);
      builderDialog.close();
    } catch (err) {
      showToast(`Fehler: ${err.message}`);
    }
  });

  return {
    openFixtureBuilder,
    renderCustomProfilesList,
  };
}
