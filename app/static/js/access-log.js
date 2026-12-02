/* Renderer log mandiri: metadata saja; tidak pernah menerima kode akses atau material kunci. */
(function () {
  "use strict";
  var PHASES = ["Request", "Approve", "Generate K", "Encrypt", "Kirim (WA)", "Decrypt", "Open"], E = App.esc;
  function clock(at) { if (!at) return "–"; var d = new Date(at); return d.toLocaleTimeString("en-GB", {timeZone:"Asia/Jakarta",hour12:false}) + "." + String(d.getMilliseconds()).padStart(3,"0"); }
  function duration(ms) { return ms < 1000 ? App.fmtNum(ms,2) + " ms" : App.fmtNum(ms / 1000,2) + " s"; }
  function event(at,phase,actor,op,message,result) { return {at:at,phase:phase,actor:actor,op:op,message:message,detail:{},duration_ms:null,result:result || null}; }
  function timeline(r) {
    var events = [event(r.created_at,"Request","A","request_access",r.requester.username + " meminta " + AccessUI.scopeText(r.scope) + " milik " + r.owner.username)];
    if (r.status === "ditolak") { events.push(event(r.decided_at,"Approve","B","reject","Permintaan ditolak pemilik","invalid")); return events; }
    if (r.decided_at) {
      events.push(event(r.decided_at,"Approve","B","approve","Permintaan disetujui pemilik"));
      events.push(event(r.decided_at,"Generate K","server","key_metadata","Persetujuan membuat kunci berbagi AES-256; disimpan terbungkus AES-256-GCM"));
      events.push(event(r.decided_at,"Encrypt","server","code_metadata","Kode akses dibungkus untuk peminta · RSA-2048 OAEP-SHA256"));
      events.push(event(null,"Kirim (WA)","-","out_of_band",r.redeemed ? "Pengiriman kode dilakukan di luar Awan; waktunya tidak dicatat" : "Kode akses perlu dikirim di luar Awan melalui WA atau email"));
    }
    if (r.redeemed) { events.push(event(null,"Decrypt","server","redeemed","Kode akses sudah ditebus; waktu penebusan tidak tersedia","match")); events.push(event(null,"Open","server","open_data","Akses data terbuka sampai " + App.fmtDateTime(r.expires_at),"ok")); }
    if (r.status === "dicabut") events.push(event(null,"Open","B","revoke","Akses sudah dicabut pemilik; waktu pencabutan tidak tersedia","invalid"));
    if (r.status === "kedaluwarsa") events.push(event(r.expires_at,"Kirim (WA)","server","expire","Akses sudah kedaluwarsa","invalid"));
    return events;
  }
  function requestStatus(r) { return r.status === "ditolak" ? "rejected" : r.status === "dicabut" ? "revoked" : r.status === "kedaluwarsa" ? "expired" : AccessUI.canView(r) ? "complete" : r.status === "disetujui" ? "waiting" : "pending"; }
  function AccessLog(root, request) {
    this.root = root; this.request = request; this.events = []; this.simulation = false;
    var self = this;
    root.querySelector("[data-log-copy]").onclick = function () { AccessUI.copy(self.text()); };
    root.querySelector("[data-log-download]").onclick = function () {
      var url = URL.createObjectURL(new Blob([self.text()],{type:"text/plain;charset=utf-8"})), a = document.createElement("a");
      a.href = url; a.download = "akses-" + self.request.id + ".log"; a.click(); setTimeout(function () { URL.revokeObjectURL(url); },1000);
    };
  }
  AccessLog.prototype.text = function () {
    var simulation = this.simulation;
    return (simulation ? "Simulasi demo" : "Timeline ringkasan: waktu operasi kripto dan waktu penebusan tidak tersedia") + "\n" + this.events.map(function (e) { return clock(e.at) + "  " + e.actor + "  " + e.op + "  " + e.message + (simulation && e.duration_ms != null ? " (" + e.duration_ms + " ms)" : "") + (e.result ? " " + e.result : ""); }).join("\n");
  };
  AccessLog.prototype.render = function (request, state) {
    this.request = request; this.simulation = !!state; this.events = state ? state.events : timeline(request);
    var events = this.events, simulation = this.simulation, status = state ? state.status : requestStatus(request), q = this.root.querySelector.bind(this.root);
    var failure = ["failed","revoked","expired","rejected"].includes(status), running = status === "running", waiting = status === "waiting";
    var labels = {idle:"Belum dijalankan",pending:"Menunggu persetujuan",running:"Berjalan",waiting:"Menunggu kode akses",complete:"Akses terbuka",failed:"Gagal",revoked:"Akses dicabut",expired:"Akses kedaluwarsa",rejected:"Permintaan ditolak"};
    q("[data-log-status]").textContent = labels[status];
    q("[data-log-state]").className = "access-state " + (failure ? "is-bad" : status === "complete" ? "is-ok" : running ? "is-running" : ""); q("[data-log-state]").textContent = failure ? "✗" : status === "complete" ? "✓" : "";
    q("[data-log-limit]").hidden = simulation; q("[data-log-total]").hidden = !simulation;
    var last = events[events.length - 1], lastPhase = last ? PHASES.indexOf(last.phase) : -1;
    q("[data-log-total]").textContent = events.length ? duration(Math.max(0,new Date(last.at)-new Date(events[0].at)) + (last.duration_ms || 0)) : "0 ms";
    q("[data-log-keys]").innerHTML = '<dl class="access-kv"><dt>Peminta (A)</dt><dd>' + E(request.requester.username) + '</dd><dt>Pemilik (B)</dt><dd>' + E(request.owner.username) + '</dd><dt>Kunci berbagi</dt><dd>AES-256 · nilai kunci tidak ditampilkan</dd><dt>Kode akses</dt><dd class="mono">RSA-2048 OAEP-SHA256</dd><dt>Penyimpanan kunci</dt><dd class="mono">AES-256-GCM</dd><dt>Fingerprint</dt><dd class="desc">Fingerprint peminta tersedia pada dialog kode akses milik pemilik. Fingerprint kunci berbagi belum tersedia dari API.</dd></dl>';
    q("[data-log-phases]").innerHTML = PHASES.map(function (phase,index) {
      var rows = events.filter(function (e) { return e.phase === phase; }), first = rows[0], latest = rows[rows.length - 1];
      var invalid = latest && latest.result === "invalid", skipped = failure && !rows.length;
      var cls = skipped ? "is-skipped" : invalid ? "is-failed" : waiting && phase === "Kirim (WA)" ? "is-waiting" : rows.length ? running && index === lastPhase ? "is-running" : "is-done" : "";
      var ms = rows.reduce(function (sum,e) { return sum + (e.duration_ms || 0); },0);
      return '<div class="access-phase ' + cls + '"><span class="phase-label">' + E(phase) + '</span><div class="phase-bar"><span>' + (skipped ? "Dilewati" : invalid ? "Gagal" : waiting && phase === "Kirim (WA)" ? "Menunggu" : rows.length ? simulation ? E(duration(ms)) : "Dari status" : "–") + '</span><span aria-hidden="true">' + (invalid ? "✗" : cls === "is-done" ? "✓" : cls === "is-running" ? "◌" : "") + '</span></div><span class="phase-time">' + (first ? E(clock(first.at)) : "–") + '</span></div>';
    }).join("");
    q("[data-log-lines]").innerHTML = events.length ? events.map(function (e) {
      var success = ["match","ok"].includes(e.result);
      return '<div class="log-line ' + (e.result === "invalid" ? "is-bad" : success ? "is-ok" : e.op === "key_hygiene" ? "is-muted" : "") + '"><span class="log-time">' + E(clock(e.at)) + '</span><span class="log-actor">' + E(e.actor) + '</span><span class="log-message">' + E(e.message) + (simulation && e.duration_ms != null ? ' <span class="muted">(' + E(duration(e.duration_ms)) + ')</span>' : '') + (success ? " ✓ " + E(e.result) : e.result === "invalid" ? " ✗" : "") + '</span></div>';
    }).join("") : '<p class="desc">Pilih skenario lalu tekan Jalankan.</p>';
  };
  window.AccessLog = AccessLog;
})();
