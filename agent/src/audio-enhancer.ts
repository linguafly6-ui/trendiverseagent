/**
 * Convierte los enlaces a /api/tts en reproductores de audio nativos.
 * Se ejecuta sobre el DOM del chat sin tocar app.tsx.
 */
export function enhanceAudioLinks() {
  const replace = () => {
    document.querySelectorAll('a[href^="/api/tts"]').forEach((node) => {
      const a = node as HTMLAnchorElement;
      if (a.dataset.enhanced) return;
      a.dataset.enhanced = "1";

      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "none";
      audio.src = a.getAttribute("href") || "";
      audio.style.width = "100%";
      audio.style.marginTop = "8px";
      audio.style.borderRadius = "10px";

      a.replaceWith(audio);
    });
  };

  const observer = new MutationObserver(replace);
  observer.observe(document.body, { childList: true, subtree: true });
  replace();
}
