/* Komponen akses bersama. Blob hanya hidup selama dialog persetujuan terbuka. */
(function () {
  "use strict";
  var E = App.esc;
  function fingerprint(fp) {
    if (!fp) return '<span class="muted">Belum dibuat</span>';
    return '<span class="fingerprint mono">' + E(fp.split(":").slice(0, 8).join(":") + "…") + '</span> <button class="btn btn-ghost" type="button" data-copy-fp="' + E(fp) + '" aria-label="Salin fingerprint lengkap">Salin</button>';
  }
  async function copy(value) {
    try { await navigator.clipboard.writeText(value); App.toast("Berhasil disalin"); }
    catch (e) { App.toast("Tidak bisa menyalin. Pilih teks lalu salin secara manual.", "error"); }
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-copy-fp]");
    if (b) copy(b.dataset.copyFp);
  });
  function dialog(title, content) {
    var dlg = document.createElement("dialog"); dlg.className = "dialog access-dialog";
    var heading = "access-dialog-heading";
    dlg.setAttribute("aria-labelledby", heading);
    dlg.innerHTML = '<div class="dialog-body"><h3 id="' + heading + '">' + E(title) + '</h3>' + content + '</div>';
    document.body.appendChild(dlg);
    var previous = document.activeElement;
    dlg.addEventListener("close", function () { dlg.replaceChildren(); dlg.remove(); if (previous && previous.isConnected) previous.focus(); }, {once: true});
    dlg.showModal(); return dlg;
  }
  function requestAccess(user) {
    return new Promise(function (resolve) {
      var dlg = dialog("Minta akses ke " + user.username, '<p class="desc">Pemilik akan melihat permintaanmu sebelum membagikan profil, KTP, dan dokumen.</p><form id="access-request-form"><label for="access-note">Catatan (opsional)</label><textarea class="textarea" id="access-note" maxlength="1000" rows="3"></textarea><div class="form-alert" role="alert" hidden></div><div class="access-actions"><button class="btn" type="button" data-cancel>Batal</button><button class="btn btn-primary" type="submit">Minta akses</button></div></form>');
      var sent = false;
      dlg.addEventListener("close", function () { resolve(sent); }, {once: true});
      dlg.querySelector("[data-cancel]").onclick = function () { dlg.close(); };
      dlg.querySelector("form").onsubmit = async function (e) {
        e.preventDefault(); var btn = e.submitter; App.setBusy(btn, true);
        try { await api.post("/access-requests", {owner_user_id: user.id, note: dlg.querySelector("textarea").value.trim()}); sent = true; App.toast("Permintaan akses terkirim"); dlg.close(); }
        catch (err) { App.formAlert(dlg.querySelector(".form-alert"), err.detail); }
        finally { App.setBusy(btn, false); }
      };
      dlg.querySelector("textarea").focus();
    });
  }
  async function approve(r) {
    if (!await App.confirm({title: "Bagikan data pribadi?", body: r.owner.username + " akan berbagi profil, KTP, dan dokumen dengan " + r.requester.username + ". Teks kunci perlu dikirim melalui WhatsApp atau email.", confirm: "Setujui"})) return false;
    var dlg = dialog("Menyiapkan akses", '<p class="desc" role="status"><i data-lucide="loader-circle" class="spin"></i> <span id="approve-progress">Membuat kunci sesi…</span></p>');
    var progress = ["Membungkus dengan kunci publik " + r.requester.username + "…", r.signed ? "Menandatangani…" : "Menyiapkan teks tanpa tanda tangan…"], idx = 0;
    var ticker = setInterval(function () { var el = dlg.querySelector("#approve-progress"); if (el) el.textContent = progress[Math.min(idx++, progress.length - 1)]; }, 100);
    var busy = true, result = null;
    dlg.addEventListener("cancel", function (e) { if (busy) e.preventDefault(); });
    try {
      result = await api.post("/access-requests/" + encodeURIComponent(r.id) + "/approve");
      clearInterval(ticker); busy = false;
      var link = location.origin + "/akses/" + encodeURIComponent(r.id);
      var message = "Awan: " + r.owner.username + " menyetujui permintaan aksesmu. Masuk sebagai " + r.requester.username + ", lalu tempel teks kunci berikut di " + link + "\n\n" + result.key_blob;
      dlg.innerHTML = '<div class="dialog-body"><h3 id="access-dialog-heading">Kirim teks kunci</h3><p class="notice notice-warn">Teks ini hanya ditampilkan sekali.</p><p class="desc">Kirim melalui saluran yang kamu percaya. Teks ini dibungkus untuk ' + E(r.requester.username) + '.</p><label for="approved-blob">Teks kunci</label><textarea readonly class="textarea key-blob" id="approved-blob" rows="5" spellcheck="false"></textarea><p>Fingerprint K: ' + fingerprint(result.key_fingerprint) + '</p><p class="desc">' + (result.signed ? 'RSA-PSS · ditandatangani pemilik' : 'Tidak ditandatangani') + '</p><div class="access-actions"><button class="btn" id="blob-copy">Salin</button><a class="btn" id="blob-wa" target="_blank" rel="noopener noreferrer">Kirim via WhatsApp</a><a class="btn" id="blob-mail">Kirim via email</a></div><label class="access-check"><input type="checkbox" id="blob-sent">Saya sudah mengirim teks ini</label><div class="access-actions"><button class="btn btn-primary" id="blob-done" disabled>Selesai</button></div></div>';
      dlg.querySelector("textarea").value = result.key_blob;
      dlg.querySelector("#blob-wa").href = "https://wa.me/?text=" + encodeURIComponent(message);
      dlg.querySelector("#blob-mail").href = "mailto:?subject=" + encodeURIComponent("Awan · akses data #" + r.id) + "&body=" + encodeURIComponent(message);
      dlg.querySelector("#blob-copy").onclick = function () { copy(dlg.querySelector("textarea").value); };
      dlg.querySelector("#blob-sent").onchange = function (e) { dlg.querySelector("#blob-done").disabled = !e.target.checked; };
      dlg.querySelector("#blob-done").onclick = function () { dlg.close(); };
      // Blob tidak dipertahankan setelah dialog ditutup.
      result = null; message = null;
      App.icons(dlg); dlg.querySelector("textarea").focus();
      await new Promise(function (resolve) { dlg.addEventListener("close", resolve, {once: true}); });
      return true;
    } catch (err) { dlg.close(); App.toast(err.detail || "Tidak bisa menyetujui permintaan.", "error"); return false; }
    finally { clearInterval(ticker); result = null; }
  }
  async function action(r, name) {
    if (name === "approve") return approve(r);
    var reject = name === "reject";
    if (!await App.confirm({title: reject ? "Tolak permintaan?" : "Cabut akses?", body: reject ? "Peminta tidak akan bisa membuka datamu." : "Peminta tidak bisa memuat data atau mengunduh file lagi setelah akses dicabut.", confirm: reject ? "Tolak" : "Cabut", danger: true})) return false;
    try { await api.post("/access-requests/" + encodeURIComponent(r.id) + "/" + name); App.toast(reject ? "Permintaan ditolak" : "Akses dicabut"); return true; }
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
  window.AccessUI = {fingerprint: fingerprint, copy: copy, request: requestAccess, action: action, tabs: tabs};
})();
