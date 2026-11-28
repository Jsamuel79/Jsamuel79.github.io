// ?diag=1 : mesures à l'écran, à envoyer en capture depuis le vrai téléphone. Rien n'est transmis.
export function createDiag(renderer) {
  const box = document.createElement("pre"); box.className = "diag"; document.body.appendChild(box);
  const gl = renderer.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const start = performance.now();
  let last = null, count = 0, since = 0, fps = 0, recent = 0, worst = 0, worstRecent = 0, slow = 0, resizes = 0, readyAt = null;
  return {
    resized() { resizes++; },
    ready() { readyAt = performance.now(); worst = worstRecent = recent = slow = 0; last = null; },
    frame(now, section, w, h) {
      if (last !== null && !document.hidden) {
        const ms = now - last;
        if (ms < 2000) { recent = Math.max(recent, ms); if (readyAt !== null) { worst = Math.max(worst, ms); if (ms > 34) slow++; } }
      }
      last = now; count++;
      if (now - since < 1000) return;
      fps = (count * 1000) / (now - since); count = 0; since = now; worstRecent = recent; recent = 0;
      box.textContent = [
        `${fps.toFixed(0)} images/s`,
        `pire image : ${worstRecent.toFixed(0)} ms (1 s), ${worst.toFixed(0)} ms (depuis la barre)`,
        `images > 34 ms : ${slow}`,
        `prêt en ${readyAt === null ? "..." : ((readyAt - start) / 1000).toFixed(1) + " s"}`,
        `canvas ${w}x${h} x${renderer.getPixelRatio().toFixed(2)}, redimensionné ${resizes} fois`,
        `écran ${innerWidth}x${innerHeight}, dpr ${devicePixelRatio}`,
        `${renderer.info.render.calls} appels, ${(renderer.info.render.triangles / 1000).toFixed(0)} k triangles, section ${section}`,
        gpu,
      ].join("\n");
    },
  };
}
