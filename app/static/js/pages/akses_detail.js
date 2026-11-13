(function () {
  "use strict";
  var PHASES = ["Request", "Approve", "Generate K", "Encrypt", "Sign", "Kirim (WA)", "Verify", "Decrypt", "Open"];
  var E = App.esc, $ = function (s) { return document.querySelector(s); };
  function clock(at) {
    var date = new Date(at);
    return date.toLocaleTimeString("en-GB", {timeZone: "Asia/Jakarta", hour12: false}) + "." + String(date.getMilliseconds()).padStart(3, "0");
  }
  function dur(ms) { return ms < 1000 ? App.fmtNum(ms, 2) + " ms" : App.fmtNum(ms / 1000, 2) + " s"; }
  // Detail hanya mengizinkan metadata publik. Jangan menggemakan blob atau payload.
  function line(event) {
    return clock(event.at) + "  " + event.actor + "  " + event.op + "  " + event.message + (event.detail && event.detail.fp ? " · fp " + event.detail.fp : "") + (event.duration_ms != null ? " (" + event.duration_ms + " ms)" : "") + (["valid", "match", "ok"].includes(event.result) ? " ✓ " + event.result : event.result === "invalid" ? " ✗ invalid" : "");
  }
  App.page("buyer", async function (me) {
    var root = $("#access-detail"), id = root.dataset.requestId, base = "/access-requests/" + encodeURIComponent(id);
    var request = await api.get(base), events = [], tab = "summary", timer = null, disposed = false, pollBusy = null, viewing = 0;
    var objectUrls = [], scenarioName = new URLSearchParams(location.search).get("scenario"), simulation = api.mock && !!scenarioName;
    var player = null;
    function clearViewer() { viewing++; objectUrls.forEach(function (url) { URL.revokeObjectURL(url); }); objectUrls = []; $("#shared-viewer").replaceChildren(); }
    function keyDetails(signed) {
      $("#key-details").innerHTML = '<dl class="access-kv"><dt>Peminta (A)</dt><dd>' + E(request.requester.username) + ' · ' + AccessUI.fingerprint(request.requester.fingerprint) + '</dd><dt>Pemilik (B)</dt><dd>' + E(request.owner.username) + ' · ' + AccessUI.fingerprint(request.owner.fingerprint) + '</dd><dt>Kunci sesi K</dt><dd>AES-256 · ' + AccessUI.fingerprint(request.key_fingerprint) + '</dd><dt>Pembungkus K</dt><dd class="mono">RSA-OAEP · SHA-256 · 2048 bit</dd><dt>Tanda tangan</dt><dd class="mono">' + (signed ? 'RSA-PSS (opsional)' : 'Tidak ditandatangani') + '</dd><dt>Penyimpanan K</dt><dd class="mono">AES-256-GCM, dibungkus kunci server</dd></dl>';
    }
    function renderSummary() {
      var owner = request.owner.id === me.id, requester = request.requester.id === me.id;
      var html = '<div class="panel-body"><div class="section-head"><h2 class="section-title">' + E(request.requester.username) + ' → ' + E(request.owner.username) + '</h2>' + App.badge(request.status) + '</div><p class="desc">Profil, foto KTP, dan dokumen pribadi. Pemilik dapat mencabut akses kapan saja.</p><dl class="access-kv"><dt>Dibuat</dt><dd>' + E(App.fmtDateTime(request.created_at)) + '</dd><dt>Catatan</dt><dd class="access-note">' + E(request.note || "Tidak ada catatan") + '</dd><dt>Disetujui</dt><dd>' + E(App.fmtDateTime(request.approved_at)) + '</dd><dt>Dibuka</dt><dd>' + E(App.fmtDateTime(request.opened_at)) + '</dd></dl><div class="access-actions">';
      if (owner && request.status === "menunggu") html += '<button class="btn btn-primary" data-action="approve">Setujui</button><button class="btn btn-danger" data-action="reject">Tolak</button>';
      if (owner && ["disetujui", "terbuka"].includes(request.status)) html += '<button class="btn btn-danger" data-action="revoke">Cabut akses</button>';
      if (requester && request.status === "terbuka") html += '<button class="btn btn-primary" data-show-data>Lihat data</button>';
      html += '</div>';
      if (requester && request.status === "disetujui") html += '<form id="redeem-form" class="redeem-form"><h3>Tempel kunci</h3><p class="desc">Tempel teks utuh dari pemilik data, termasuk awalan AWAN1.</p><label for="key-blob">Teks kunci dari WhatsApp atau email</label><textarea class="textarea key-blob" id="key-blob" rows="4" required spellcheck="false" autocomplete="off"></textarea><div id="redeem-result" aria-live="polite"></div><button class="btn btn-primary btn-lg" type="submit">Buka akses</button></form>';
      if (owner && request.status === "disetujui") html += '<p class="notice notice-warn">Teks kunci sudah ditampilkan sekali. Jika hilang, cabut akses ini agar peminta dapat membuat permintaan baru.</p>';
      if (["ditolak", "dicabut"].includes(request.status)) html += '<p class="desc">Data bersama tidak tersedia untuk permintaan ini.</p>';
      $("#summary").innerHTML = html + '</div>';
      $("#tab-data").disabled = request.status !== "terbuka" || !requester;
      var form = $("#redeem-form");
      if (form) form.onsubmit = async function (e) {
        e.preventDefault(); var btn = e.submitter; App.setBusy(btn, true);
        try {
          await api.post(base + "/redeem", {key_blob: $("#key-blob").value.trim()});
          $("#key-blob").value = ""; App.toast("Akses berhasil dibuka"); await refresh(); await selectTab("data");
        } catch (err) {
          $("#key-blob").value = "";
          $("#redeem-result").innerHTML = '<p class="form-alert"><span>' + E(err.detail) + (err.code ? ' <span class="mono">(' + E(err.code) + ')</span>' : '') + '<br>Minta pemilik data mengirim ulang teks kunci yang utuh untuk akun ini.</span></p>';
          $("#key-blob").focus();
        } finally { App.setBusy(btn, false); }
      };
      keyDetails(request.signed); App.icons();
    }
    function renderLog(data, state) {
      events = data;
      var signed = state && state.signed != null ? state.signed : request.signed;
      var failed = state ? state.failed : data.some(function (e) { return e.op === "abort"; }) && request.status !== "terbuka";
      var done = state ? state.complete : request.status === "terbuka";
      var running = state ? state.running : false;
      var waiting = state ? state.waiting : request.status === "disetujui";
      var last = data[data.length - 1], stateText = failed ? "Gagal" : done ? "Akses terbuka" : waiting ? "Menunggu teks kunci" : running ? "Berjalan" : request.status === "dicabut" ? "Akses dicabut" : request.status === "ditolak" ? "Permintaan ditolak" : "Belum selesai";
      $("#access-state").className = "access-state " + (failed ? "is-bad" : done ? "is-ok" : running && !waiting ? "is-running" : "");
      $("#access-state").textContent = failed ? "✗" : done ? "✓" : "";
      $("#access-state-text").textContent = stateText;
      $("#access-total").textContent = data.length ? dur(Math.max(0, new Date(last.at) - new Date(data[0].at)) + (last.duration_ms || 0)) : "0 ms";
      var lastPhase = last ? PHASES.indexOf(last.phase) : -1;
      $("#access-phases").innerHTML = PHASES.map(function (phase, index) {
        var rows = data.filter(function (e) { return e.phase === phase; }), first = rows[0], latest = rows[rows.length - 1];
        var skipped = !signed && ["Sign", "Verify"].includes(phase) || failed && !rows.length && index > lastPhase;
        var invalid = latest && latest.result === "invalid";
        var cls = skipped ? "is-skipped" : invalid ? "is-failed" : waiting && phase === "Kirim (WA)" ? "is-waiting" : rows.length ? running && index === lastPhase ? "is-running" : "is-done" : "";
        var duration = rows.reduce(function (sum, e) { return sum + (e.duration_ms || 0); }, 0);
        return '<div class="access-phase ' + cls + '"><span class="phase-label">' + E(phase) + '</span><div class="phase-bar"><span>' + (skipped ? "Dilewati" : waiting && phase === "Kirim (WA)" ? "Menunggu" : rows.length ? E(dur(duration)) : "–") + '</span><span aria-hidden="true">' + (invalid ? "✗" : cls === "is-done" ? "✓" : cls === "is-running" ? "◌" : "") + '</span></div><span class="phase-time">' + (first ? clock(first.at) : "–") + '</span></div>';
      }).join("");
      $("#access-log").innerHTML = data.length ? data.map(function (event) {
        var success = ["valid", "match", "ok"].includes(event.result);
        return '<div class="log-line ' + (event.result === "invalid" ? "is-bad" : success ? "is-ok" : event.op === "key_hygiene" ? "is-muted" : "") + '"><span class="log-time">' + E(clock(event.at)) + '</span><span class="log-actor">' + E(event.actor) + '</span><span class="log-message">' + E(event.message) + (event.detail && event.detail.fp ? ' <span class="fingerprint">' + E(event.detail.fp.split(":").slice(0, 8).join(":") + "…") + '</span>' : '') + (event.duration_ms != null ? ' <span class="muted">(' + E(dur(event.duration_ms)) + ')</span>' : '') + (success ? " ✓ " + E(event.result) : event.result === "invalid" ? " ✗ invalid" : "") + '</span></div>';
      }).join("") : '<p class="desc">' + (simulation ? 'Pilih skenario lalu tekan Jalankan.' : 'Belum ada aktivitas.') + '</p>';
      if (state) keyDetails(signed);
    }
    async function viewer() {
      clearViewer(); var generation = viewing;
      var holder = $("#shared-viewer"); holder.innerHTML = '<div class="panel panel-body"><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text"></span></div>';
      try {
        // Periksa izin setiap membuka viewer, termasuk setelah pencabutan di sesi lain.
        request = await api.get(base);
        if (generation !== viewing || disposed) return;
        if (request.status !== "terbuka" || request.requester.id !== me.id) { renderSummary(); clearViewer(); await selectTab("summary"); return; }
        var data = await api.get(base + "/data?alg=" + algorithm);
        if (generation !== viewing || disposed) return;
        var labels = {full_name:"Nama lengkap",nik:"NIK",birth_date:"Tanggal lahir",gender:"Jenis kelamin",nationality:"Kewarganegaraan",marital_status:"Status perkawinan",address:"Alamat",phone:"Nomor HP",bank_account:"Rekening bank",religion:"Agama",health_notes:"Riwayat kesehatan"};
        holder.innerHTML = '<div class="notice"><i data-lucide="eye"></i><span>Kamu melihat data milik <strong>' + E(data.owner.username) + '</strong> · akses dibuka ' + E(App.fmtDateTime(request.opened_at)) + '</span></div><div class="panel access-viewer-panel"><header class="panel-header"><h3>Profil bersama · hanya baca</h3><label class="row" for="shared-alg">Algoritma <select class="select" id="shared-alg"><option value="aes">AES</option><option value="rc4">RC4</option><option value="des">DES</option></select></label></header>' + Object.keys(labels).map(function (key) { return '<div class="form-row"><div class="form-row-label">' + E(labels[key]) + '</div><div class="form-row-control">' + E(data.profile.data[key] || "–") + '</div></div>'; }).join("") + '<footer class="panel-footer mono">' + E(algorithm.toUpperCase()) + ' · ' + E(dur(data.profile.decrypt_ms)) + '</footer></div><div class="panel access-viewer-panel"><header class="panel-header"><h3>Foto KTP</h3></header><div class="panel-body" id="shared-ktp"></div></div><div class="panel access-viewer-panel"><header class="panel-header"><h3>Dokumen dan media</h3></header><div id="shared-files"></div></div>';
        $("#shared-alg").value = algorithm; $("#shared-alg").onchange = function (e) { algorithm = e.target.value; viewer(); };
        if (data.id_card_file_id) {
          var url = await api.sharedFile(id, {id: data.id_card_file_id, category: "id_card"}, algorithm);
          if (generation !== viewing || disposed) { URL.revokeObjectURL(url); return; }
          objectUrls.push(url); $("#shared-ktp").innerHTML = '<div class="ktp-frame"><img alt="Foto KTP milik ' + E(data.owner.username) + '" src="' + E(url) + '"></div>';
        } else $("#shared-ktp").textContent = "Belum ada foto KTP.";
        $("#shared-files").innerHTML = data.files.length ? data.files.map(function (file) { return App.fileRow(file, '<button class="btn" data-download="' + E(file.id) + '">Unduh</button>') + (file.category === "video" ? '<video controls preload="none" aria-label="' + E(file.name) + '" data-video="' + E(file.id) + '"></video>' : ''); }).join("") : '<p class="panel-body desc">Belum ada dokumen.</p>';
        $("#shared-files").onclick = async function (e) {
          var button = e.target.closest("[data-download]"); if (!button || button.disabled) return;
          var file = data.files.find(function (f) { return String(f.id) === button.dataset.download; }); button.disabled = true;
          try { var downloadUrl = await api.sharedFile(id, file, algorithm); if (generation !== viewing || disposed) { URL.revokeObjectURL(downloadUrl); return; } objectUrls.push(downloadUrl); var a = document.createElement("a"); a.href = downloadUrl; a.download = file.name; a.click(); }
          catch (err) { App.toast(err.detail, "error"); if ([401,403,404].includes(err.status)) { clearViewer(); selectTab("summary"); } }
          finally { button.disabled = false; }
        };
        for (var file of data.files.filter(function (f) { return f.category === "video"; })) {
          var mediaUrl = await api.sharedFile(id, file, algorithm);
          if (generation !== viewing || disposed) { URL.revokeObjectURL(mediaUrl); return; }
          objectUrls.push(mediaUrl); holder.querySelector('[data-video="' + file.id + '"]').src = mediaUrl;
        }
        App.icons(holder);
      } catch (err) { if (generation === viewing) { clearViewer(); holder.innerHTML = '<p class="form-alert">' + E(err.detail || "Tidak bisa memuat data bersama.") + '</p>'; } }
    }
    var algorithm = "aes";
    async function selectTab(name) {
      if (name === "data" && $("#tab-data").disabled) name = "summary";
      tab = name;
      if (name !== "data") clearViewer();
      document.querySelectorAll("[data-tab]").forEach(function (b) { var selected = b.dataset.tab === name; b.classList.toggle("is-active", selected); b.setAttribute("aria-selected", selected); b.tabIndex = selected ? 0 : -1; });
      $("#summary").hidden = name !== "summary"; $("#log-panel").hidden = name !== "log"; $("#shared-viewer").hidden = name !== "data";
      if (name === "data") await viewer();
    }
    async function refresh() {
      if (disposed) return;
      // Aksi harus menunggu pembacaan yang sedang berjalan, lalu mengambil status terbaru.
      if (pollBusy) { await pollBusy; return refresh(); }
      pollBusy = updateRequest();
      try { await pollBusy; } finally { pollBusy = null; }
    }
    async function updateRequest() {
      try {
        var previous = request.status; request = await api.get(base);
        if (disposed) return;
        if (previous !== request.status) { renderSummary(); if (tab === "data" && request.status !== "terbuka") await selectTab("summary"); }
        if (!simulation) { var result = await api.get(base + "/events"); if (!disposed) renderLog(result.items); }
      } catch (err) { if (err.status !== 401) App.toast(err.detail || "Tidak bisa memperbarui aktivitas.", "error"); }
    }
    function poll() {
      clearTimeout(timer);
      // Viewer tetap memeriksa pencabutan; status final selain viewer tidak dipolling.
      if (!disposed && (!simulation && ["menunggu", "disetujui"].includes(request.status) || tab === "data")) timer = setTimeout(async function () { await refresh(); poll(); }, 2000);
    }
    AccessUI.tabs(document, "[data-tab]", async function (b) { await selectTab(b.dataset.tab); poll(); });
    $("#summary").onclick = async function (e) {
      if (e.target.closest("[data-show-data]")) { await selectTab("data"); poll(); return; }
      var b = e.target.closest("[data-action]"); if (!b || b.disabled) return; b.disabled = true;
      try { if (await AccessUI.action(request, b.dataset.action)) { await refresh(); renderSummary(); App.refreshAccessCount(); poll(); } }
      finally { b.disabled = false; }
    };
    $("#log-copy").onclick = function () { AccessUI.copy(events.map(line).join("\n")); };
    $("#log-download").onclick = function () {
      var url = URL.createObjectURL(new Blob([events.map(line).join("\n")], {type: "text/plain;charset=utf-8"})); var a = document.createElement("a");
      a.href = url; a.download = "akses-" + id + (simulation ? "-" + $("#scenario").value : "") + ".log"; a.click(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    };
    renderSummary();
    if (simulation) {
      $("#scenario-controls").hidden = false;
      $("#scenario").value = ScenarioPlayer.names.includes(scenarioName) ? scenarioName : "happy-path";
      player = new ScenarioPlayer(function (state) {
        renderLog(state.events, state);
        var justWaiting = state.waiting && $("#manual-step").hidden;
        $("#manual-step").hidden = !state.waiting; $("#scenario-play").disabled = state.running;
        $("#scenario").disabled = state.running; $("#scenario-fast").disabled = state.running;
        if (justWaiting) { $("#scenario-blob").value = state.blob; $("#scenario-blob").focus(); }
        if (!state.waiting) $("#scenario-blob").value = "";
      });
      $("#scenario-play").onclick = async function () { try { await player.play($("#scenario").value, $("#scenario-fast").checked); } catch (err) { App.toast(err.message, "error"); } };
      $("#scenario-reset").onclick = function () { player.reset(); };
      $("#scenario").onchange = function () { player.reset(); var url = new URL(location.href); url.searchParams.set("scenario", $("#scenario").value); history.replaceState(null, "", url); };
      $("#scenario-redeem").onclick = function () { player.redeem($("#scenario-blob").value); };
      await selectTab("log");
    } else { await refresh(); await selectTab(root.dataset.view); }
    poll();
    function cleanup() { disposed = true; clearTimeout(timer); clearViewer(); if (player) player.destroy(); var input = $("#key-blob"); if (input) input.value = ""; }
    window.addEventListener("pagehide", cleanup);
    window.addEventListener("pageshow", function (e) { if (e.persisted) location.reload(); });
    document.addEventListener("visibilitychange", async function () { if (!document.hidden && !disposed) { await refresh(); poll(); } });
  });
})();
