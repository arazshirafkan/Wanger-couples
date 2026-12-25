// The camera inside the app. Resolves with a photo (Blob or File), or null when the person backs out.
import { icon } from "./art.js";
import { t } from "./i18n.js";
import { $, buzz, layer, pickFile } from "./ui.js";

const RATIOS = [["3:4", 3 / 4], ["1:1", 1], ["9:16", 9 / 16]];

export function takePhoto() {
  return new Promise(resolve => {
    let stream = null, track = null, caps = {}, facing = "environment", ratio = 0, zoom = 1, torch = false, done = false;
    const s = layer("cam", t("takePhoto"), `<div class="row sp"><button class="round dark" data-close aria-label="${t("close")}">${icon("x")}</button><button class="round dark" id="fl" aria-label="${t("flash")}" aria-pressed="false" hidden>${icon("flash")}</button></div>
      <div class="view"><div class="crop" id="cr"><video id="vd" autoplay playsinline muted></video></div><div class="off" id="no" hidden>${icon("camera")}<p>${t("camOff")}</p><button class="btn" id="rt">${t("retry")}</button></div></div>
      <div class="row camopt"><button class="pillb" id="ra"></button><span class="pillb" id="zo" role="group" aria-label="${t("zoom")}"></span></div>
      <div class="row camgo"><button class="round dark big2" id="ga" aria-label="${t("changePhoto")}">${icon("image")}</button><button class="shot" id="sh" aria-label="${t("takePhoto")}" disabled></button><button class="round dark big2" id="fc" aria-label="${t("flip")}">${icon("turncam")}</button></div>`,
    () => end(null));
    const video = $("#vd", s);
    const stop = () => { stream?.getTracks().forEach(x => x.stop()); stream = null; };
    const end = photo => { if (done) return; done = true; stop(); s.close(); resolve(photo); };
    /** The lens zooms where the browser lets it; otherwise the middle of the picture is used. */
    const lens = () => caps.zoom && zoom >= caps.zoom.min && zoom <= caps.zoom.max;
    const draw = () => {
      $("#cr", s).style.aspectRatio = RATIOS[ratio][1]; $("#cr", s).style.setProperty("--r", RATIOS[ratio][1]);
      $("#ra", s).textContent = RATIOS[ratio][0];
      video.style.transform = `scale(${(facing === "user" ? -1 : 1) * (lens() ? 1 : zoom)},${lens() ? 1 : zoom})`;
      $("#zo", s).innerHTML = [...(caps.zoom?.min < 1 ? [.5] : []), 1, 2].map(z => `<button data-z="${z}" class="${z === zoom ? "on" : ""}" aria-pressed="${z === zoom}">${z}×</button>`).join("");
      $("#fl", s).hidden = !caps.torch; $("#fl", s).setAttribute("aria-pressed", torch); $("#fl", s).classList.toggle("lit", torch);
    };
    const open = async () => {
      stop(); caps = {}; zoom = 1; torch = false; $("#sh", s).disabled = true; $("#no", s).hidden = true;
      try {
        const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1440 } } });
        if (done) return got.getTracks().forEach(x => x.stop());
        stream = got; [track] = stream.getVideoTracks(); caps = track.getCapabilities?.() || {};
        video.srcObject = stream; await video.play();
        $("#sh", s).disabled = false;
      } catch (e) { console.warn("camera", e.name); if (!done) $("#no", s).hidden = false; }
      if (!done) draw();
    };
    $("#rt", s).onclick = open;
    $("#ra", s).onclick = () => { ratio = (ratio + 1) % RATIOS.length; draw(); };
    $("#fc", s).onclick = () => { facing = facing === "user" ? "environment" : "user"; open(); };
    $("#zo", s).onclick = e => { const z = +e.target.dataset.z; if (!z) return; zoom = z; if (caps.zoom) track.applyConstraints({ advanced: [{ zoom: lens() ? z : Math.max(1, caps.zoom.min) }] }).catch(() => {}); draw(); };
    $("#fl", s).onclick = async () => { try { await track.applyConstraints({ advanced: [{ torch: !torch }] }); torch = !torch; } catch { /* the lamp is busy */ } draw(); };
    $("#ga", s).onclick = async () => { const f = await pickFile(); if (f) end(f); };
    $("#sh", s).onclick = () => {
      const w = video.videoWidth, h = video.videoHeight, r = RATIOS[ratio][1], z = lens() ? 1 : zoom;
      const cw = Math.min(w, h * r) / z, ch = cw / r, c = document.createElement("canvas");
      c.width = Math.round(cw); c.height = Math.round(ch);
      c.getContext("2d").drawImage(video, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, c.width, c.height);
      buzz("medium"); c.toBlob(b => end(b), "image/jpeg", .92);
    };
    draw(); open();
  });
}
