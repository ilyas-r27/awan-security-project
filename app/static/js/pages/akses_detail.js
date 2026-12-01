(function () {
  "use strict";
  var E = App.esc, $ = function (s) { return document.querySelector(s); };
  App.page("buyer", async function (me) {
    var root = $("#access-detail"), id = Number(root.dataset.requestId), base = "/access-requests/" + id;
    var request = await api.get(base), tab = "summary", timer = null, disposed = false, refreshJob = null;
    var simulation = api.mock && new URLSearchParams(location.search).has("scenario"), player = null;
    var log = new AccessLog($("[data-access-log]"), request), algorithm = "aes", generation = 0, urls = [];
    function clearViewer() { SignatureUI.unmount($("#shared-viewer")); generation++; urls.forEach(function (url) { URL.revokeObjectURL(url); }); urls = []; $("#shared-viewer").onclick = null; $("#shared-viewer").replaceChildren(); }
    function renderSummary() {
      var owner = request.owner.id === me.id, requester = request.requester.id === me.id;
      $("#detail-status").innerHTML = AccessUI.badge(request);
      var html = '<div class="panel-body"><div class="section-head"><h2 class="section-title">' + E(request.requester.username) + ' → ' + E(request.owner.username) + '</h2></div><div class="access-actions">' + AccessUI.scopeChips(request.scope) + '</div><dl class="access-kv"><dt>Dibuat</dt><dd>' + E(App.fmtDateTime(request.created_at)) + '</dd><dt>Diputuskan</dt><dd>' + E(App.fmtDateTime(request.decided_at)) + '</dd><dt>Berlaku sampai</dt><dd>' + E(App.fmtDateTime(request.expires_at)) + '</dd><dt>Status</dt><dd>' + AccessUI.badge(request) + '</dd></dl><div class="access-actions">';
      if (owner && request.status === "menunggu") html += '<button class="btn btn-primary" data-action="approve">Setujui</button><button class="btn btn-danger" data-action="reject">Tolak</button>';
      if (owner && request.status === "disetujui") html += '<button class="btn" data-action="code">Salin ulang kode</button><button class="btn btn-danger" data-action="revoke">Cabut akses</button>';
      if (requester && AccessUI.canView(request)) html += '<button class="btn btn-primary" data-show-data>Lihat data</button>';
      html += '</div>';
      if (requester && request.status === "disetujui" && !request.redeemed) html += '<form id="redeem-form" class="redeem-form"><h3>Tempel kode akses</h3><p class="desc">Tempel kode dari pemilik data. Spasi dan baris baru tetap diterima.</p><label for="access-code">Kode akses dari WhatsApp atau email</label><textarea class="textarea access-code" id="access-code" name="access_code" rows="4" maxlength="2000" required spellcheck="false" autocomplete="off"></textarea><div id="redeem-result" aria-live="polite"></div><button class="btn btn-primary btn-lg" type="submit">Buka akses</button></form>';
      if (["ditolak","dicabut","kedaluwarsa"].includes(request.status)) html += '<p class="notice notice-warn">' + E({ditolak:"Permintaan ditolak pemilik",dicabut:"Akses sudah dicabut pemilik",kedaluwarsa:"Akses sudah kedaluwarsa"}[request.status]) + '</p>';
      $("#summary").innerHTML = html + '</div>';
      $("#tab-data").disabled = !requester || !AccessUI.canView(request);
      var form = $("#redeem-form");
      if (form) form.onsubmit = async function (e) {
        e.preventDefault(); var btn = e.submitter; App.setBusy(btn,true);
        try {
          await api.post(base + "/redeem", {access_code:$("#access-code").value});
          $("#access-code").value = ""; await refresh(); App.toast("Akses berhasil dibuka"); await selectTab("data"); poll();
        } catch (err) {
          var input = $("#access-code"), result = $("#redeem-result");
          if (input) { input.value = ""; input.focus(); }
          if (result) result.innerHTML = '<p class="form-alert">' + E(err.detail) + '</p>';
        } finally { App.setBusy(btn,false); }
      };
      if (!simulation) log.render(request); App.icons(root);
    }
    async function viewer() {
      clearViewer(); var current = generation, holder = $("#shared-viewer");
      holder.innerHTML = '<div class="panel panel-body"><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text"></span></div>';
      try {
        var latest = await api.get(base); if (current !== generation || disposed) return; request = latest; renderSummary();
        if (!AccessUI.canView(request) || request.requester.id !== me.id) { await selectTab("summary"); return; }
        var data = await api.get(base + "/data"); if (current !== generation || disposed) return;
        var labels = {full_name:"Nama lengkap",nik:"NIK",birth_date:"Tanggal lahir",gender:"Jenis kelamin",nationality:"Kewarganegaraan",marital_status:"Status perkawinan",address:"Alamat",phone:"Nomor HP",bank_account:"Rekening bank",religion:"Agama",health_notes:"Riwayat kesehatan"};
        holder.innerHTML = '<div class="notice"><i data-lucide="eye"></i><span>Kamu melihat data milik <strong>' + E(data.owner.username) + '</strong> · berlaku sampai ' + E(App.fmtDateTime(data.expires_at)) + '</span></div><div class="panel access-viewer-panel"><header class="panel-header"><h3>Data bersama · hanya baca</h3><label class="row" for="shared-alg">Algoritma file <select class="select" id="shared-alg"><option value="aes">AES</option><option value="rc4">RC4</option><option value="des">DES</option></select></label></header><p class="panel-body desc">Profil dan daftar file merupakan snapshot saat permintaan disetujui.</p></div>' + (data.profile ? '<section class="panel access-viewer-panel" id="shared-profile"><header class="panel-header"><h3>Profil</h3></header>' + Object.keys(labels).map(function (key) { return '<div class="form-row"><div class="form-row-label">' + E(labels[key]) + '</div><div class="form-row-control">' + E(data.profile[key] || "–") + '</div></div>'; }).join("") + '</section>' : '') + (request.scope.id_card ? '<section class="panel access-viewer-panel"><header class="panel-header"><h3>Foto KTP</h3></header><div class="panel-body" id="shared-ktp"></div></section>' : '') + (request.scope.documents ? '<section class="panel access-viewer-panel"><header class="panel-header"><h3>Dokumen</h3></header><div id="shared-documents"></div></section>' : '');
        $("#shared-alg").value = algorithm;
        $("#shared-alg").onchange = function (e) { algorithm = e.target.value; viewer(); };
        var documents = data.files.filter(function (f) { return f.category === "document"; });
        var cards = data.files.filter(function (f) { return f.category === "id_card"; });
        function fileRow(file) { return App.fileRow(file,'<button class="btn" data-download="' + file.id + '">Unduh</button>', SignatureUI.placeholder(file,base + "/files/" + file.id + "/signature")); }
        if ($("#shared-documents")) $("#shared-documents").innerHTML = documents.length ? documents.map(fileRow).join("") : '<p class="panel-body desc">Belum ada dokumen dalam snapshot.</p>';
        if ($("#shared-ktp")) $("#shared-ktp").innerHTML = cards.length ? cards.map(function (f) { return '<div data-card="' + f.id + '"><span class="skeleton skeleton-text"></span></div>' + fileRow(f); }).join("") : '<p class="desc">Belum ada foto KTP dalam snapshot.</p>';
        SignatureUI.mount(holder);
        holder.onclick = async function (e) {
          var btn = e.target.closest("[data-download]"); if (!btn || btn.disabled) return;
          var file = data.files.find(function (f) { return f.id === +btn.dataset.download; }); if (!file) return;
          btn.disabled = true;
          try {
            var url = await api.sharedFile(id,file,algorithm);
            if (current !== generation || disposed) { URL.revokeObjectURL(url); return; }
            urls.push(url); var a = document.createElement("a"); a.href = url; a.download = file.name; a.click();
          } catch (err) { clearViewer(); App.toast(err.detail,"error"); await refresh(); }
          finally { btn.disabled = false; }
        };
        for (var card of cards) {
          var url = await api.sharedFile(id,card,algorithm);
          if (current !== generation || disposed) { URL.revokeObjectURL(url); return; }
          urls.push(url); holder.querySelector('[data-card="' + card.id + '"]').innerHTML = '<div class="ktp-frame"><img src="' + E(url) + '" alt="Foto KTP milik ' + E(data.owner.username) + '"></div>';
        }
        App.icons(holder);
      } catch (err) {
        if (current === generation && !disposed) { clearViewer(); holder.innerHTML = '<p class="form-alert" role="alert">' + E(err.detail || "Tidak bisa memuat data bersama.") + '</p>'; App.toast(err.detail || "Tidak bisa memuat data bersama.","error"); }
      }
    }
    async function selectTab(name) {
      if (name === "data" && $("#tab-data").disabled) name = "summary";
      tab = name; if (name !== "data") clearViewer();
      document.querySelectorAll("[data-tab]").forEach(function (b) { var selected = b.dataset.tab === name; b.classList.toggle("is-active",selected); b.setAttribute("aria-selected",selected); b.tabIndex = selected ? 0 : -1; });
      $("#summary").hidden = name !== "summary"; $("#log-panel").hidden = name !== "log"; $("#shared-viewer").hidden = name !== "data";
      if (name !== "summary" && $("#access-code")) $("#access-code").value = "";
      if (name === "data") await viewer();
    }
    async function refresh() {
      if (disposed) return;
      if (refreshJob) { await refreshJob; return refresh(); }
      refreshJob = (async function () {
        try {
          var previous = JSON.stringify(request), latest = await api.get(base); if (disposed) return; request = latest;
          if (previous !== JSON.stringify(request)) { renderSummary(); if (tab === "data" && !AccessUI.canView(request)) await selectTab("summary"); }
          if (!simulation) log.render(request);
        } catch (err) { if (err.status !== 401) { if (tab === "data") clearViewer(); App.toast(err.detail,"error"); } }
      })();
      try { await refreshJob; } finally { refreshJob = null; }
    }
    function poll() {
      clearTimeout(timer);
      if (!disposed && (!simulation && ["menunggu","disetujui"].includes(request.status) || tab === "data")) timer = setTimeout(async function () { await refresh(); poll(); },2000);
    }
    AccessUI.tabs(document,"[data-tab]",async function (b) { await selectTab(b.dataset.tab); poll(); });
    $("#summary").onclick = async function (e) {
      if (e.target.closest("[data-show-data]")) { await selectTab("data"); poll(); return; }
      var b = e.target.closest("[data-action]"); if (!b || b.disabled) return; b.disabled = true;
      try { if (await AccessUI.action(request,b.dataset.action)) { await refresh(); App.refreshAccessCount(); poll(); } }
      finally { b.disabled = false; }
    };
    renderSummary();
    if (simulation) {
      $("#scenario-controls").hidden = false;
      var name = new URLSearchParams(location.search).get("scenario"); $("#scenario").value = ScenarioPlayer.names.includes(name) ? name : "happy-path";
      player = new ScenarioPlayer(function (state) {
        log.render(request,state); var waiting = state.status === "waiting", justWaiting = waiting && $("#manual-step").hidden;
        $("#manual-step").hidden = !waiting; var busy = ["running","waiting"].includes(state.status);
        $("#scenario-play").disabled = busy; $("#scenario").disabled = busy; $("#scenario-fast").disabled = busy;
        if (justWaiting) { $("#scenario-code").value = state.code; $("#scenario-code").focus(); }
        if (!waiting) $("#scenario-code").value = "";
      });
      $("#scenario-play").onclick = async function () { try { await player.play($("#scenario").value,$("#scenario-fast").checked); } catch (err) { App.toast(err.message,"error"); } };
      $("#scenario-reset").onclick = function () { player.reset(); };
      $("#scenario").onchange = function () { player.reset(); var url = new URL(location.href); url.searchParams.set("scenario",$("#scenario").value); history.replaceState(null,"",url); };
      $("#scenario-redeem").onclick = function () { player.redeem($("#scenario-code").value); };
      await selectTab("log");
    } else { await selectTab(root.dataset.view); }
    poll();
    window.addEventListener("pagehide",function () { disposed = true; clearTimeout(timer); clearViewer(); if (player) player.destroy(); if ($("#access-code")) $("#access-code").value = ""; });
    window.addEventListener("pageshow",function (e) { if (e.persisted) location.reload(); });
    document.addEventListener("visibilitychange",async function () { if (!document.hidden && !disposed) { await refresh(); poll(); } });
  });
})();
