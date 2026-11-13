/* Player skenario lokal. Tidak menjalankan kriptografi atau mengubah izin akses. */
(function () {
  "use strict";
  var NAMES = ["happy-path", "tampered", "forged", "wrong-key", "unsigned-happy"];
  function encoded(value) { return btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function sample(name) {
    return "AWAN1." + encoded(JSON.stringify({request_id: "a3f9c2", demo: true, scenario: name, recipient: name === "wrong-key" ? "other-account" : "dzaky"})) + "." + encoded(name === "unsigned-happy" ? "unsigned" : name === "forged" ? "forged-demo-signature" : "demo-signature");
  }
  function ScenarioPlayer(onUpdate) {
    this.onUpdate = onUpdate; this.token = 0; this.timer = null; this.reset();
  }
  ScenarioPlayer.names = NAMES;
  ScenarioPlayer.prototype.reset = function () {
    clearTimeout(this.timer); this.token++;
    this.events = []; this.running = false; this.waiting = false; this.failed = false; this.complete = false;
    this.index = 0; this.pauseOffset = 0; this.startAt = 0; this.scenario = null; this.blob = ""; this.notify();
  };
  ScenarioPlayer.prototype.notify = function () {
    this.onUpdate({events: this.events.slice(), running: this.running, waiting: this.waiting, failed: this.failed, complete: this.complete, signed: this.scenario ? this.scenario.signed : null, blob: this.waiting ? this.blob : ""});
  };
  ScenarioPlayer.prototype.play = async function (name, fast) {
    this.reset(); var token = this.token;
    if (!NAMES.includes(name)) throw new Error("Skenario tidak dikenal.");
    var response = await fetch("/static/mock/scenarios/" + name + ".json", {cache: "no-store"});
    if (!response.ok) throw new Error("Skenario tidak tersedia.");
    var scenario = await response.json();
    if (token !== this.token) return;
    this.scenario = scenario; this.speed = fast ? 4 : 1; this.startAt = Date.now(); this.blob = sample(name);
    this.running = true; this.notify(); this.schedule(0);
  };
  ScenarioPlayer.prototype.schedule = function (previousOffset) {
    var self = this, step = this.scenario.steps[this.index], token = this.token;
    if (!step) { this.running = false; this.complete = true; this.notify(); return; }
    this.timer = setTimeout(function () {
      if (token !== self.token) return;
      var event = Object.assign({}, step, {at: new Date(self.startAt + step.offset_ms + self.pauseOffset).toISOString()});
      self.events.push(event); self.index++;
      if (step.op === "abort") { self.failed = true; self.running = false; self.blob = ""; self.notify(); return; }
      if (step.wait) { self.waiting = true; self.notify(); return; }
      if (self.index === self.scenario.steps.length) { self.running = false; self.complete = true; self.blob = ""; }
      self.notify();
      if (self.running) self.schedule(step.offset_ms);
    }, Math.max(0, step.offset_ms - previousOffset) / this.speed);
  };
  ScenarioPlayer.prototype.redeem = function (value) {
    if (!this.waiting) return;
    this.waiting = false; this.pauseOffset += 4200;
    if (value.trim() !== this.blob) {
      var signed = this.scenario.signed;
      this.events.push({at: new Date(this.startAt + this.scenario.steps[this.index - 1].offset_ms + this.pauseOffset).toISOString(), phase: signed ? "Verify" : "Decrypt", actor: "server", op: "abort", message: signed ? "Tanda tangan tidak valid: teks contoh telah diubah" : "Teks kunci rusak atau sudah diubah", detail: {}, duration_ms: 1.8, result: "invalid"});
      this.running = false; this.failed = true; this.blob = ""; this.notify(); return;
    }
    this.blob = ""; this.notify(); this.schedule(this.scenario.steps[this.index - 1].offset_ms);
  };
  ScenarioPlayer.prototype.destroy = function () { this.reset(); };
  window.ScenarioPlayer = ScenarioPlayer;
})();
