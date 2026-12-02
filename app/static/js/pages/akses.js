(function () {
  "use strict";
  App.page("buyer", async function () {
    var box = "incoming", items = [], version = 0, E = App.esc;
    var list = document.querySelector("#access-list"), error = document.querySelector("#access-error");
    async function load() {
      var v = ++version;
      list.innerHTML = '<div class="panel-body"><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text"></span></div>';
      App.formAlert(error, null);
      try { var data = await api.get("/access-requests?box=" + box); if (v !== version) return; items = data.items; render(); }
      catch (err) { if (v === version) { list.innerHTML = App.emptyState("Belum bisa memuat data", "Coba buka tab ini lagi."); App.formAlert(error, err.detail); } }
      App.icons(list);
    }
    function render() {
      if (!items.length) { list.innerHTML = App.emptyState("Belum ada permintaan", box === "incoming" ? "Permintaan untuk datamu akan muncul di sini." : "Tekan Minta akses untuk meminta data pembeli lain."); return; }
      list.innerHTML = '<table class="table access-table"><thead><tr><th>' + (box === "incoming" ? "Peminta" : "Pemilik") + '</th><th>Cakupan</th><th>Waktu</th><th>Status</th><th>Aksi</th></tr></thead><tbody>' + items.map(function (r) {
        var person = box === "incoming" ? r.requester : r.owner;
        var actions = '<a class="btn" href="/akses/' + r.id + '">Detail</a>';
        if (box === "incoming" && r.status === "menunggu") actions += '<button class="btn btn-primary" data-action="approve" data-id="' + r.id + '">Setujui</button><button class="btn btn-danger" data-action="reject" data-id="' + r.id + '">Tolak</button>';
        if (box === "incoming" && r.status === "disetujui") actions += '<button class="btn" data-action="code" data-id="' + r.id + '">Salin ulang kode</button><button class="btn btn-danger" data-action="revoke" data-id="' + r.id + '">Cabut</button>';
        if (box === "outgoing" && r.status === "disetujui") actions += '<a class="btn btn-primary" href="/akses/' + r.id + (r.redeemed ? '/data' : '') + '">' + (r.redeemed ? 'Lihat data' : 'Tempel kode') + '</a>';
        return '<tr><td data-label="' + (box === "incoming" ? "Peminta" : "Pemilik") + '"><strong>' + E(person.username) + '</strong><div class="mono muted">#' + r.id + '</div></td><td data-label="Cakupan"><div class="access-actions">' + AccessUI.scopeChips(r.scope) + '</div></td><td data-label="Waktu">' + E(App.fmtDateTime(r.created_at)) + (r.status === "disetujui" ? '<p class="desc">Berlaku sampai ' + E(App.fmtDateTime(r.expires_at)) + '</p>' : '') + '</td><td data-label="Status">' + AccessUI.badge(r) + '</td><td data-label="Aksi"><div class="access-actions">' + actions + '</div></td></tr>';
      }).join("") + '</tbody></table>';
    }
    AccessUI.tabs(document, "[data-box]", function (b) {
      box = b.dataset.box;
      document.querySelectorAll("[data-box]").forEach(function (el) { var selected = el === b; el.classList.toggle("is-active", selected); el.setAttribute("aria-selected", selected); el.tabIndex = selected ? 0 : -1; });
      list.setAttribute("aria-labelledby", b.id); load();
    });
    var requestButton = document.querySelector("#request-access");
    requestButton.disabled = false;
    requestButton.onclick = async function () {
      requestButton.disabled = true;
      try { if (await AccessUI.request()) document.querySelector('[data-box="outgoing"]').click(); }
      finally { requestButton.disabled = false; }
    };
    list.onclick = async function (e) {
      var btn = e.target.closest("[data-action]"); if (!btn || btn.disabled) return;
      btn.disabled = true;
      try { if (await AccessUI.action(items.find(function (r) { return r.id === +btn.dataset.id; }), btn.dataset.action)) { await load(); App.refreshAccessCount(); } }
      finally { btn.disabled = false; }
    };
    await load();
  });
})();
