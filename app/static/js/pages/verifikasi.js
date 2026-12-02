(function () {
  "use strict";
  App.page(null,function (me) {
    var input = document.getElementById("verify-file"), zone = document.getElementById("verify-drop");
    var form = document.getElementById("verify-form"), submit = document.getElementById("verify-submit"), clear = document.getElementById("verify-clear");
    var selected = document.getElementById("verify-selected"), result = document.getElementById("verify-result"), error = document.getElementById("verify-error");
    var file = null, busy = false, version = 0, alive = true;
    document.querySelectorAll("[data-session-home]").forEach(function (link) { link.href = App.HOME[me.role] || "/masuk"; });
    function choose(next) {
      if (busy) return;
      version++; file = null; result.replaceChildren(); App.formAlert(error,null);
      selected.hidden = true; selected.replaceChildren(); clear.hidden = true; submit.disabled = true; input.value = "";
      if (!next) return;
      if (!/\.pdf$/i.test(next.name) || next.type && !["application/pdf","application/octet-stream"].includes(next.type)) { App.formAlert(error,"File bukan PDF yang bisa dibaca"); return; }
      if (next.size > 20 * 1024 * 1024) { App.formAlert(error,"Ukuran PDF maksimal 20 MB"); return; }
      file = next; selected.textContent = next.name + " · " + App.fmtBytes(next.size); selected.hidden = false; clear.hidden = false; submit.disabled = false;
    }
    input.onchange = function () { choose(input.files[0]); };
    ["dragenter","dragover"].forEach(function (type) { zone.addEventListener(type,function (e) { e.preventDefault(); if (!busy) zone.classList.add("is-over"); }); });
    ["dragleave","drop"].forEach(function (type) { zone.addEventListener(type,function (e) { e.preventDefault(); zone.classList.remove("is-over"); }); });
    zone.addEventListener("drop",function (e) { if (!busy) choose(e.dataTransfer.files[0]); });
    clear.onclick = function () { choose(null); input.focus(); };
    form.onsubmit = async function (event) {
      event.preventDefault(); if (!file || busy) return;
      var current = ++version; busy = true; input.disabled = true; clear.disabled = true; App.formAlert(error,null); result.replaceChildren();
      result.setAttribute("aria-busy","true"); App.setBusy(submit,true,"Memverifikasi…");
      try {
        var data = await api.postRaw("/signatures/verify",file,"application/pdf");
        if (alive && current === version) { result.innerHTML = SignatureUI.resultHtml(data); App.icons(result); }
      } catch (err) { if (alive && current === version) App.formAlert(error,err.detail); }
      finally { busy = false; if (alive) { input.disabled = false; clear.disabled = false; result.removeAttribute("aria-busy"); App.setBusy(submit,false); submit.disabled = !file; } }
    };
    window.addEventListener("pagehide",function () { alive = false; version++; file = null; input.value = ""; result.replaceChildren(); selected.replaceChildren(); });
    window.addEventListener("pageshow",function (e) { if (e.persisted) location.reload(); });
  });
})();
