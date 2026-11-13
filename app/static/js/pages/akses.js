(function () {
  "use strict";
  App.page("buyer", async function (me) {
    var box = "incoming", items = [], users = [], version = 0;
    var list = document.querySelector("#access-list"), error = document.querySelector("#access-error");
    var E = App.esc;
    async function load() {
      var v = ++version;
      list.innerHTML = '<div class="panel-body"><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text"></span><span class="skeleton skeleton-text"></span></div>';
      App.formAlert(error, null);
      try {
        var data = await api.get(box === "search" ? "/users?q=" + encodeURIComponent(document.querySelector("#search-q").value.trim()) : "/access-requests?box=" + box);
        if (v !== version) return;
        if (box === "search") { users = data.items; renderUsers(); } else { items = data.items; renderRequests(); }
      } catch (err) { if (v === version) { list.innerHTML = App.emptyState("Belum bisa memuat data", "Coba buka tab ini lagi."); App.formAlert(error, err.detail); } }
      App.icons(list);
    }
    function renderUsers() {
      list.innerHTML = users.length ? users.map(function (u) {
        return '<article class="access-user"><div class="grow"><strong>' + E(u.username) + '</strong><div>' + (u.has_keypair ? AccessUI.fingerprint(u.fingerprint) : '<span class="desc">Belum punya kunci publik</span>') + '</div></div><span' + (!u.has_keypair ? ' title="Pengguna ini belum punya kunci publik"' : '') + '><button class="btn btn-primary" data-request="' + u.id + '"' + (!u.has_keypair ? ' disabled aria-label="Pengguna ini belum punya kunci publik"' : '') + '>Minta akses</button></span></article>';
      }).join("") : App.emptyState("Pengguna tidak ditemukan", "Coba username lain.");
    }
    function renderRequests() {
      if (!items.length) { list.innerHTML = App.emptyState("Belum ada permintaan", box === "incoming" ? "Permintaan untuk datamu akan muncul di sini." : "Cari pengguna untuk meminta akses data."); return; }
      list.innerHTML = '<table class="table access-table"><thead><tr><th>' + (box === "incoming" ? "Peminta" : "Pemilik") + '</th><th>Catatan</th><th>Waktu</th><th>Status</th><th>Aksi</th></tr></thead><tbody>' + items.map(function (r) {
        var person = box === "incoming" ? r.requester : r.owner;
        var actions = '<a class="btn" href="/akses/' + E(r.id) + '">Detail</a>';
        if (box === "incoming" && r.status === "menunggu") actions += '<button class="btn btn-primary" data-action="approve" data-id="' + E(r.id) + '">Setujui</button><button class="btn btn-danger" data-action="reject" data-id="' + E(r.id) + '">Tolak</button>';
        if (box === "incoming" && ["disetujui", "terbuka"].includes(r.status)) actions += '<button class="btn btn-danger" data-action="revoke" data-id="' + E(r.id) + '">Cabut</button>';
        if (box === "outgoing" && r.status === "disetujui") actions += '<a class="btn btn-primary" href="/akses/' + E(r.id) + '">Tempel kunci</a>';
        if (box === "outgoing" && r.status === "terbuka") actions += '<a class="btn btn-primary" href="/akses/' + E(r.id) + '/data">Lihat data</a>';
        return '<tr><td data-label="' + (box === "incoming" ? "Peminta" : "Pemilik") + '"><strong>' + E(person.username) + '</strong><div class="mono muted">#' + E(r.id) + '</div></td><td data-label="Catatan">' + E(r.note || "–") + '</td><td data-label="Waktu">' + E(App.fmtDateTime(r.created_at)) + '</td><td data-label="Status">' + App.badge(r.status) + '</td><td data-label="Aksi"><div class="access-actions">' + actions + '</div></td></tr>';
      }).join("") + '</tbody></table>';
    }
    AccessUI.tabs(document, "[data-box]", function (b) {
      box = b.dataset.box;
      document.querySelectorAll("[data-box]").forEach(function (el) { var selected = el === b; el.classList.toggle("is-active", selected); el.setAttribute("aria-selected", selected); el.tabIndex = selected ? 0 : -1; });
      list.setAttribute("aria-labelledby", b.id); document.querySelector("#user-search").hidden = box !== "search"; load();
    });
    document.querySelector("#user-search").onsubmit = function (e) { e.preventDefault(); load(); };
    list.onclick = async function (e) {
      var btn = e.target.closest("[data-request], [data-action]"); if (!btn || btn.disabled) return;
      btn.disabled = true;
      try {
        if (btn.dataset.request) { if (await AccessUI.request(users.find(function (u) { return u.id === +btn.dataset.request; }))) document.querySelector('[data-box="outgoing"]').click(); }
        else if (await AccessUI.action(items.find(function (r) { return r.id === btn.dataset.id; }), btn.dataset.action)) { await load(); App.refreshAccessCount(); }
      } finally { btn.disabled = false; }
    };
    await load();
  });
})();
