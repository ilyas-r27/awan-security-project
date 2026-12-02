/* Simulasi terpisah dari izin akses nyata; tidak membuat material kunci. */
(function () {
  "use strict";
  var NAMES = ["happy-path", "wrong-code", "revoked", "expired"];
  function sampleCode() { return btoa(Array.from({length:256}, function () { return String.fromCharCode(Math.floor(Math.random() * 256)); }).join("")); }
  function ScenarioPlayer(onUpdate) { this.onUpdate = onUpdate; this.token = 0; this.timer = null; this.reset(); }
  ScenarioPlayer.names = NAMES;
  ScenarioPlayer.prototype.reset = function () {
    clearTimeout(this.timer); this.token++; this.events = []; this.status = "idle";
    this.index = 0; this.pauseOffset = 0; this.startAt = 0; this.scenario = null; this.code = ""; this.notify();
  };
  ScenarioPlayer.prototype.notify = function () { this.onUpdate({events:this.events.slice(), status:this.status, code:this.status === "waiting" ? this.code : ""}); };
  ScenarioPlayer.prototype.play = async function (name, fast) {
    this.reset(); var token = this.token;
    if (!NAMES.includes(name)) throw new Error("Skenario tidak dikenal.");
    var response = await fetch("/static/mock/scenarios/" + name + ".json", {cache:"no-store"});
    if (!response.ok) throw new Error("Skenario tidak tersedia.");
    var scenario = await response.json(); if (token !== this.token) return;
    this.scenario = scenario; this.speed = fast ? 4 : 1; this.startAt = Date.now(); this.code = sampleCode();
    this.status = "running"; this.notify(); this.schedule(0);
  };
  ScenarioPlayer.prototype.schedule = function (previousOffset) {
    var self = this, step = this.scenario.steps[this.index], token = this.token;
    if (!step) { this.status = "complete"; this.notify(); return; }
    this.timer = setTimeout(function () {
      if (token !== self.token) return;
      self.events.push(Object.assign({}, step, {at:new Date(self.startAt + step.offset_ms + self.pauseOffset).toISOString()})); self.index++;
      if (["abort", "revoke", "expire"].includes(step.op)) { self.status = {abort:"failed",revoke:"revoked",expire:"expired"}[step.op]; self.code = ""; self.notify(); return; }
      if (step.wait) { self.status = "waiting"; self.notify(); return; }
      if (self.index === self.scenario.steps.length) { self.status = "complete"; self.code = ""; }
      self.notify(); if (self.status === "running") self.schedule(step.offset_ms);
    }, Math.max(0, step.offset_ms - previousOffset) / this.speed);
  };
  ScenarioPlayer.prototype.redeem = function (value) {
    if (this.status !== "waiting") return;
    this.pauseOffset += 4200;
    if (value.replace(/\s/g, "") !== this.code) {
      this.events.push({at:new Date(this.startAt + this.scenario.steps[this.index - 1].offset_ms + this.pauseOffset).toISOString(),phase:"Decrypt",actor:"server",op:"abort",message:"Kode akses tidak valid",detail:{},duration_ms:6.9,result:"invalid"});
      this.status = "failed"; this.code = ""; this.notify(); return;
    }
    this.status = "running"; this.code = ""; this.notify(); this.schedule(this.scenario.steps[this.index - 1].offset_ms);
  };
  ScenarioPlayer.prototype.destroy = function () { this.reset(); };
  window.ScenarioPlayer = ScenarioPlayer;
})();
