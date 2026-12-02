/* Komponen akses data, mengikuti kontrak backend di docs/api-contract.md. */
(function () {
  "use strict";
  var E = App.esc;
  var SCOPES = {profile: "Profil", id_card: "Foto KTP", documents: "Dokumen"};
  function scopeText(scope) { return Object.keys(SCOPES).filter(function (key) { return scope && scope[key]; }).map(function (key) { return SCOPES[key]; }).join(", "); }
  function scopeChips(scope) { return Object.keys(SCOPES).filter(function (key) { return scope && scope[key]; }).map(function (key) { return '<span class="badge badge-neutral">' + SCOPES[key] + '</span>'; }).join(" "); }
  function canView(r) { return r.status === "disetujui" && r.redeemed; }
  function badge(r) {
    var labels = {menunggu: "Menunggu", disetujui: r.redeemed ? "Terbuka" : "Menunggu kode", ditolak: "Ditolak", dicabut: "Dicabut", kedaluwarsa: "Kedaluwarsa"};
    return '<span class="badge badge-' + (canView(r) ? 'diterima' : E(r.status)) + '">' + E(labels[r.status] || r.status) + '</span>';
  }
  function fingerprint(fp) {
    if (!fp) return '<span class="muted">Belum tersedia</span>';
    return '<span class="fingerprint mono">' + E(fp.split(":").slice(0, 8).join(":") + "…") + '</span> <button class="btn btn-ghost" type="button" data-copy-fp="' + E(fp) + '" aria-label="Salin fingerprint lengkap">Salin</button>';
  }
  async function copy(value) {
    try { await navigator.clipboard.writeText(value); App.toast("Berhasil disalin"); }
    catch (e) { App.toast("Tidak bisa menyalin. Pilih teks lalu salin secara manual.", "error"); }
  }
  document.addEventListener("click", function (e) { var b = e.target.closest("[data-copy-fp]"); if (b) copy(b.dataset.copyFp); });
  function dialog(title, content) {
    var dlg = document.createElement("dialog"); dlg.className = "dialog access-dialog";
    dlg.setAttribute("aria-labelledby", "access-dialog-heading");
    dlg.innerHTML = '<div class="dialog-body"><h3 id="access-dialog-heading">' + E(title) + '</h3>' + content + '</div>';
    document.body.appendChild(dlg); var previous = document.activeElement;
    dlg.addEventListener("close", function () { dlg.replaceChildren(); dlg.remove(); if (previous && previous.isConnected) previous.focus(); }, {once: true});
    dlg.showModal(); return dlg;
  }
  function requestAccess() {
    return new Promise(function (resolve) {
      var dlg = dialog("Minta akses data", '<p class="desc">Masukkan username pemilik dan pilih data yang diperlukan. Video tidak termasuk.</p><form id="access-request-form"><label for="owner-username">Username pemilik</label><input class="input" id="owner-username" name="username" maxlength="64" required autocomplete="off"><fieldset class="access-scope"><legend>Cakupan data</legend>' + Object.keys(SCOPES).map(function (key) { return '<label class="access-check"><input type="checkbox" name="' + key + '" checked>' + SCOPES[key] + '</label>'; }).join("") + '</fieldset><div class="form-alert" role="alert" aria-live="polite" hidden></div><div class="access-actions"><button class="btn" type="button" data-cancel>Batal</button><button class="btn btn-primary" type="submit">Minta akses</button></div></form>');
      var sent = false;
      dlg.addEventListener("close", function () { resolve(sent); }, {once: true});
      dlg.querySelector("[data-cancel]").onclick = function () { dlg.close(); };
      dlg.querySelector("form").onsubmit = async function (e) {
        e.preventDefault(); var scope = {};
        Object.keys(SCOPES).forEach(function (key) { scope[key] = dlg.querySelector('[name="' + key + '"]').checked; });
        var alert = dlg.querySelector(".form-alert");
        if (!Object.keys(scope).some(function (key) { return scope[key]; })) { App.formAlert(alert, "Pilih minimal satu data yang diminta"); return; }
        var btn = e.submitter; App.setBusy(btn, true); App.formAlert(alert, null);
        try { await api.post("/access-requests", {username: dlg.querySelector("#owner-username").value.trim(), scope: scope}); sent = true; App.toast("Permintaan akses terkirim"); dlg.close(); }
        catch (err) { App.formAlert(alert, err.detail); }
        finally { App.setBusy(btn, false); }
      };
      dlg.querySelector("input").focus();
    });
  }
  function approveOptions(r) {
    return new Promise(function (resolve) {
      var dlg = dialog("Bagikan data pribadi?", '<p class="desc">' + E(r.owner.username) + ' akan berbagi ' + E(scopeText(r.scope)) + ' dengan ' + E(r.requester.username) + '.</p><label for="valid-days">Masa berlaku</label><select class="select" id="valid-days">' + [1,3,7,14,30].map(function (days) { return '<option value="' + days + '"' + (days === 7 ? ' selected' : '') + '>' + days + ' hari</option>'; }).join("") + '</select><p class="desc">Kirim kode akses melalui WhatsApp atau email setelah disetujui.</p><div class="access-actions"><button class="btn" data-cancel>Batal</button><button class="btn btn-primary" data-approve>Setujui</button></div>');
      var value = null;
      dlg.addEventListener("close", function () { resolve(value); }, {once:true});
      dlg.querySelector("[data-cancel]").onclick = function () { dlg.close(); };
      dlg.querySelector("[data-approve]").onclick = function () { value = +dlg.querySelector("#valid-days").value; dlg.close(); };
    });
  }
  function showCode(r, result) {
    var dlg = dialog("Kirim kode akses", '<p class="desc">Kode dibungkus untuk ' + E(r.requester.username) + '. Pemilik dapat menyalinnya kembali selama akses masih aktif.</p><label for="access-code-output">Kode akses</label><textarea readonly class="textarea access-code" id="access-code-output" rows="5" spellcheck="false" autocomplete="off"></textarea><p class="mono">' + E(result.code_algorithm) + '</p><p>Berlaku sampai ' + E(App.fmtDateTime(result.expires_at)) + '</p><p>Fingerprint peminta: ' + fingerprint(result.requester_fingerprint) + '</p><p class="desc">Cocokkan fingerprint ini dengan peminta.</p><div class="access-actions"><button class="btn" id="code-copy">Salin</button><a class="btn" id="code-wa" target="_blank" rel="noopener noreferrer">Kirim via WhatsApp</a><a class="btn" id="code-mail">Kirim via email</a><button class="btn btn-primary" id="code-done">Selesai</button></div>');
    dlg.querySelector("textarea").value = result.access_code;
    var message = "Awan: " + r.owner.username + " membagikan " + scopeText(r.scope) + ". Masuk sebagai " + r.requester.username + ", lalu tempel kode akses ini di " + location.origin + "/akses/" + r.id + ". Berlaku sampai " + App.fmtDateTime(result.expires_at) + ".\n\n" + result.access_code;
    dlg.querySelector("#code-wa").href = "https://wa.me/?text=" + encodeURIComponent(message);
    dlg.querySelector("#code-mail").href = "mailto:?subject=" + encodeURIComponent("Awan · akses data #" + r.id) + "&body=" + encodeURIComponent(message);
    dlg.querySelector("#code-copy").onclick = function () { copy(dlg.querySelector("textarea").value); };
    dlg.querySelector("#code-done").onclick = function () { dlg.close(); };
    message = null; result = null; App.icons(dlg); dlg.querySelector("textarea").focus();
    return new Promise(function (resolve) { dlg.addEventListener("close", function () { resolve(true); }, {once:true}); });
  }
  async function action(r, name) {
    if (name === "approve" || name === "code") {
      var days = name === "approve" ? await approveOptions(r) : null;
      if (name === "approve" && days == null) return false;
      var loading = dialog("Menyiapkan kode akses", '<p role="status" class="desc"><i data-lucide="loader-circle" class="spin"></i> ' + (name === "approve" ? 'Server membuat kunci berbagi dan kode akses…' : 'Memuat kode akses…') + '</p>');
      loading.addEventListener("cancel", function (e) { e.preventDefault(); }); App.icons(loading);
      try {
        var response = name === "approve" ? await api.post("/access-requests/" + r.id + "/approve", {valid_days: days}) : await api.get("/access-requests/" + r.id + "/code");
        loading.close(); return await showCode(r, response);
      } catch (err) { loading.close(); App.toast(err.detail, "error"); return false; }
    }
    var reject = name === "reject";
    if (!await App.confirm({title: reject ? "Tolak permintaan?" : "Cabut akses?", body: reject ? "Peminta tidak akan bisa membuka data dalam permintaan ini." : "Peminta tidak bisa memuat data atau mengunduh file lagi setelah akses dicabut.", confirm: reject ? "Tolak" : "Cabut", danger:true})) return false;
    try { await api.post("/access-requests/" + r.id + "/" + name); App.toast(reject ? "Permintaan ditolak" : "Akses dicabut"); return true; }
    catch (err) { App.toast(err.detail, "error"); return false; }
  }
  function tabs(root, selector, onSelect) {
    root.querySelectorAll(selector).forEach(function (b) {
      b.onclick = function () { onSelect(b); };
      b.onkeydown = function (e) {
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
        e.preventDefault(); var all = Array.from(root.querySelectorAll(selector)).filter(function (x) { return !x.disabled; });
        var i = all.indexOf(b), next = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + all.length) % all.length;
        all[next].focus(); onSelect(all[next]);
      };
    });
  }
  window.AccessUI = {fingerprint:fingerprint, copy:copy, request:requestAccess, action:action, tabs:tabs, badge:badge, scopeChips:scopeChips, scopeText:scopeText, canView:canView};
})();
