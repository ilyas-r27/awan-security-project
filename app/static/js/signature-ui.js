/* Status/detail tanda tangan PDF. Semua keputusan verifikasi berasal dari backend. */
(function () {
  "use strict";
  var E = App.esc, results = new WeakMap(), observer = null, dialogId = 0;
  function isPdf(file) { return file && file.mime_type === "application/pdf"; }
  function placeholder(file, endpoint, options) {
    if (!isPdf(file)) return "";
    return '<span class="signature-slot" data-signature-url="' + E(endpoint) + '" data-signature-file="' + E(file.id) + '" data-signature-owner="' + (options && options.owner ? "1" : "0") + '" aria-live="polite"><span class="skeleton signature-skeleton" aria-label="Memuat status tanda tangan"></span></span>';
  }
  function person(signer) { return signer ? signer.username || signer.common_name || "–" : "–"; }
  function fingerprint(fp) {
    if (!fp) return '<span class="muted">–</span>';
    return '<span class="mono fingerprint">' + E(fp.split(":").slice(0,8).join(":") + "…") + '</span> <button type="button" class="btn btn-ghost" data-signature-fp="' + E(fp) + '" aria-label="Salin fingerprint lengkap">Salin</button>';
  }
  function tone(data) { return data.valid ? "ok" : data.signed ? "bad" : "warn"; }
  function detailsHtml(data, includeMessage) {
    var html = includeMessage === false ? "" : '<p class="signature-message">' + E(data.message) + '</p>';
    html += '<dl class="signature-kv"><dt>Algoritma</dt><dd class="mono">' + E(data.algorithm) + '</dd><dt>Penanda tangan</dt><dd>' + E(person(data.signer)) + '</dd><dt>Ditandatangani</dt><dd>' + E(App.fmtDateTime(data.signed_at)) + '</dd></dl>';
    (data.signatures || []).forEach(function (item, index) {
      html += '<section class="signature-item"><h4>Tanda tangan ' + (index + 1) + '</h4><dl class="signature-kv"><dt>Penanda tangan</dt><dd>' + E(person(item.signer)) + '</dd><dt>Ditandatangani</dt><dd>' + E(App.fmtDateTime(item.signed_at)) + '</dd><dt>Fingerprint sertifikat</dt><dd>' + fingerprint(item.certificate_fingerprint) + '</dd><dt>Mencakup seluruh file</dt><dd>' + (item.covers_whole_file ? 'Ya' : 'Tidak') + '</dd><dt>Isi utuh (intact)</dt><dd>' + (item.intact ? 'Ya' : 'Tidak') + '</dd><dt>Dikenal Awan (trusted)</dt><dd>' + (item.trusted ? 'Ya' : 'Tidak') + '</dd></dl></section>';
    });
    return html;
  }
  function resultHtml(data) {
    return '<section class="signature-result signature-result-' + tone(data) + '"><p class="signature-message">' + E(data.message) + '</p>' + detailsHtml(data,false) + '</section>';
  }
  function showDetails(data) {
    var previous = document.activeElement, dlg = document.createElement("dialog");
    var heading = "signature-detail-" + (++dialogId);
    dlg.className = "dialog signature-dialog"; dlg.setAttribute("aria-labelledby",heading);
    dlg.innerHTML = '<div class="dialog-body"><h3 id="' + heading + '">Detail tanda tangan</h3>' + detailsHtml(data) + '</div><div class="dialog-footer"><button class="btn btn-primary" type="button" data-signature-close>Tutup</button></div>';
    document.body.appendChild(dlg);
    dlg.addEventListener("close",function () { dlg.replaceChildren(); dlg.remove(); if (previous && previous.isConnected) previous.focus(); },{once:true});
    dlg.querySelector("[data-signature-close]").onclick = function () { dlg.close(); };
    dlg.showModal(); dlg.querySelector("[data-signature-close]").focus(); App.icons(dlg);
  }
  function render(slot, data) {
    results.set(slot,data);
    var label = data.valid ? "✓ Ditandatangani " + person(data.signer) : data.signed ? "✗ Tanda tangan tidak valid" : "Belum ditandatangani";
    slot.innerHTML = '<span class="badge badge-' + tone(data) + '" title="' + E(data.valid ? App.fmtDateTime(data.signed_at) : data.message) + '">' + E(label) + '</span><button class="btn btn-ghost" type="button" data-signature-detail>Detail</button>' + (!data.signed && slot.dataset.signatureOwner === "1" ? '<button class="btn" type="button" data-signature-sign>Tandatangani</button>' : '');
  }
  async function load(slot) {
    if (slot.dataset.signatureLoaded || !slot.isConnected) return;
    slot.dataset.signatureLoaded = "1";
    try { var data = await api.get(slot.dataset.signatureUrl); if (slot.isConnected) render(slot,data); }
    catch (err) { if (slot.isConnected) slot.innerHTML = '<span class="badge badge-neutral" title="' + E(err.detail || "Tidak bisa memuat status tanda tangan") + '">Tidak bisa diverifikasi</span>'; }
  }
  function mount(root) {
    var slots = (root || document).querySelectorAll("[data-signature-url]:not([data-signature-mounted])");
    if (!observer && window.IntersectionObserver) observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { if (entry.isIntersecting) { observer.unobserve(entry.target); load(entry.target); } });
    },{rootMargin:"240px"});
    slots.forEach(function (slot) { slot.dataset.signatureMounted = "1"; if (observer) observer.observe(slot); else load(slot); });
  }
  function unmount(root) {
    if (!root) return;
    root.querySelectorAll("[data-signature-url]").forEach(function (slot) { if (observer) observer.unobserve(slot); results.delete(slot); });
  }
  document.addEventListener("click",async function (event) {
    var copy = event.target.closest("[data-signature-fp]");
    if (copy) {
      try { await navigator.clipboard.writeText(copy.dataset.signatureFp); App.toast("Fingerprint disalin"); }
      catch (err) { App.toast("Tidak bisa menyalin. Pilih teks lalu salin secara manual.","error"); }
      return;
    }
    var button = event.target.closest("[data-signature-detail], [data-signature-sign]");
    if (!button || button.disabled) return;
    var slot = button.closest("[data-signature-url]"), data = results.get(slot);
    if (!data) return;
    if (button.hasAttribute("data-signature-detail")) { showDetails(data); return; }
    App.setBusy(button,true,"Menandatangani…");
    try {
      var signed = await api.post("/files/" + encodeURIComponent(slot.dataset.signatureFile) + "/sign");
      if (slot.isConnected) { render(slot,signed); slot.dispatchEvent(new CustomEvent("signature:signed",{bubbles:true,detail:{fileId:Number(slot.dataset.signatureFile)}})); }
      App.toast(signed.message);
    } catch (err) { App.toast(err.detail,"error"); if (button.isConnected) App.setBusy(button,false); }
  });
  window.SignatureUI = {isPdf:isPdf, placeholder:placeholder, mount:mount, unmount:unmount, detailsHtml:detailsHtml, resultHtml:resultHtml, showDetails:showDetails, fingerprint:fingerprint};
})();
