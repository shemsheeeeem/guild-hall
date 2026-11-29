/* Attach pictures to a Give Quest / composer form. Uploads to /api/quest-uploads. */
(() => {
  const MAX = 8;
  const MAX_BYTES = 10 * 1024 * 1024;
  const TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
  const EXT = /\.(png|jpe?g|gif|webp)$/i;

  function isImageFile(f) {
    if (!f) return false;
    if (TYPES.has(f.type)) return true;
    return !f.type && EXT.test(f.name || '');
  }

  function thumbsHtml(attachments) {
    if (!attachments || !attachments.length) return '';
    return `<div class="qthumbs">${attachments.map((a) => {
      const src = a.localUrl || (a.id ? `/api/quest-uploads/${escAttr(a.id)}` : '');
      const name = escAttr(a.filename || 'picture');
      return `<span class="qthumb"><img src="${src}" alt="${name}" title="${name}"></span>`;
    }).join('')}</div>`;
  }

  function escAttr(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function create(opts) {
    const { textarea, button, input, tray, dropRoot, onError } = opts;
    const items = [];

    function error(msg) { if (typeof onError === 'function') onError(msg); }

    function render() {
      if (!tray) return;
      if (!items.length) { tray.hidden = true; tray.innerHTML = ''; return; }
      tray.hidden = false;
      tray.innerHTML = `<div class="qthumbs">${items.map((a, i) => {
        const src = a.localUrl || (a.id ? `/api/quest-uploads/${escAttr(a.id)}` : '');
        const name = escAttr(a.filename || 'picture');
        return `<span class="qthumb"><img src="${src}" alt="${name}" title="${name}"><button type="button" class="qthumb-x" data-i="${i}" aria-label="Remove ${name}">×</button></span>`;
      }).join('')}</div>`;
      tray.querySelectorAll('.qthumb-x').forEach((btn) => {
        btn.addEventListener('click', () => {
          const i = Number(btn.dataset.i);
          const it = items[i];
          if (it && it.localUrl) URL.revokeObjectURL(it.localUrl);
          items.splice(i, 1);
          render();
        });
      });
    }

    async function addFiles(fileList) {
      const files = [...(fileList || [])];
      if (!files.length) return;
      const room = MAX - items.length;
      if (room <= 0) return error(`You can attach up to ${MAX} pictures.`);
      const accepted = [];
      for (const f of files) {
        if (!isImageFile(f)) { error('Pictures must be PNG, JPG, GIF or WebP.'); continue; }
        if (f.size > MAX_BYTES) { error('Each picture must be 10 MB or smaller.'); continue; }
        if (accepted.length >= room) { error(`You can attach up to ${MAX} pictures.`); break; }
        accepted.push(f);
      }
      if (!accepted.length) return;
      const fd = new FormData();
      for (const f of accepted) fd.append('files', f, f.name || 'picture.png');
      try {
        const r = await fetch('/api/quest-uploads', { method: 'POST', body: fd });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.error || 'Upload failed.');
        for (const a of j.attachments || []) items.push({ id: a.id, filename: a.filename, mime: a.mime });
        render();
      } catch (e) {
        error(e.message || 'Could not attach that picture.');
      }
    }

    if (button) button.addEventListener('click', () => input && input.click());
    if (input) input.addEventListener('change', () => { addFiles(input.files); input.value = ''; });

    function onPaste(e) {
      const fromFiles = [...(e.clipboardData?.files || [])].filter(isImageFile);
      const fromItems = [...(e.clipboardData?.items || [])]
        .filter((it) => it.kind === 'file')
        .map((it) => it.getAsFile())
        .filter(isImageFile);
      const all = fromFiles.length ? fromFiles : fromItems;
      if (!all.length) return;
      e.preventDefault();
      addFiles(all);
    }
    if (textarea) textarea.addEventListener('paste', onPaste);

    function setDrag(on) {
      if (dropRoot) dropRoot.classList.toggle('drag-over', on);
      if (textarea) textarea.classList.toggle('drag-over', on);
    }
    if (dropRoot) {
      ['dragenter', 'dragover'].forEach((ev) => dropRoot.addEventListener(ev, (e) => {
        if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDrag(true); }
      }));
      dropRoot.addEventListener('dragleave', (e) => { if (!dropRoot.contains(e.relatedTarget)) setDrag(false); });
      dropRoot.addEventListener('drop', (e) => {
        setDrag(false);
        const files = [...(e.dataTransfer?.files || [])];
        if (files.some(isImageFile)) { e.preventDefault(); addFiles(files); }
      });
    }

    return {
      ids: () => items.map((i) => i.id),
      count: () => items.length,
      clear() { items.forEach((i) => { if (i.localUrl) URL.revokeObjectURL(i.localUrl); }); items.length = 0; render(); },
    };
  }

  window.QuestAttach = { create, thumbsHtml, MAX };
})();
