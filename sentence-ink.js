// Local ink only. The reasoning pad can export a transparent PNG, never the page underneath.
window.SentenceInk = (() => {
  'use strict';

  const icons = {
    select: 'M5 3l15 10-7 1-4 7z',
    pen: 'M4 20l1-5L17 3l4 4-12 12zM14 6l4 4',
    mark: 'M4 18l4-4 3 3-3 3H4zm3-5 10-10 5 5-10 10zM3 22h16',
    erase: 'M4 11l8-8a2 2 0 0 1 3 0l6 6a2 2 0 0 1 0 3l-8 8H8l-5-5a3 3 0 0 1 1-4zM7 9l9 8M12 20h9',
    undo: 'M9 4L3 10l6 6M3 10h11c5 0 7 3 7 8',
    clear: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7'
  };

  function mount({target, toolbar, pad = false, onChange = () => {}}) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const tools = document.createElement('div');
    const buttons = {};
    const history = [];
    const fingers = document.createElement('input');
    let mode, stroke, pointerId, visible = false, referenceWidth, observer;
    // A gloss can move the second sentence without changing either English line.
    // Keep each ink point relative to the English block it was written on.
    const anchors = target.querySelector('.gloss') ? [...target.querySelectorAll('.sentence-body > p')] : [];
    let blocks = [];
    const hasOptions = !!target.querySelector('input[type=radio]');

    target.classList.add('ink-target');
    target.classList.toggle('ink-pad', pad);
    canvas.className = 'ink-surface';
    canvas.setAttribute('aria-hidden', 'true');
    target.append(canvas);
    tools.className = 'ink-tools';
    tools.setAttribute('role', 'group');
    tools.setAttribute('aria-label', pad ? '근거 손글씨 도구' : '문제 필기 도구');
    const labels = {
      select: hasOptions ? '선택' : '스크롤', pen:'펜', mark:'형광펜', erase:'지우개',
      undo:'되돌리기', clear:'전체 지우기'
    };
    for (const [key, label] of Object.entries(labels)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.tool = key;
      button.title = label;
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[key] + '"/></svg>';
      button.append(label);
      button.onclick = () => {
        if (stroke) return;
        if (key === 'undo' || key === 'clear') {
          if (key === 'undo') history.pop();
          else history.push({tool:'clear'});
          replay();
          changed();
        } else {
          activate(key);
        }
      };
      buttons[key] = button;
      tools.append(button);
    }
    // iPadOS may identify as a Mac. Keep palms off the canvas by default on iPads.
    const touch = navigator.maxTouchPoints > 0;
    fingers.type = 'checkbox';
    fingers.checked = !(/iPad/.test(navigator.userAgent) ||
      (touch && /Mac/.test(navigator.platform)));
    if (touch) {
      const label = document.createElement('label');
      label.append(fingers, '손가락 필기');
      tools.append(label);
    }
    toolbar.replaceChildren(tools);

    function activate(tool) {
      mode = tool;
      for (const key of ['select','pen','mark','erase']) {
        buttons[key].setAttribute('aria-pressed', String(key === mode));
      }
      canvas.classList.toggle('ink-active', mode !== 'select');
    }

    function changed() {
      buttons.undo.disabled = !history.length;
      buttons.clear.disabled = !visible;
      onChange(visible);
    }

    // Store points in relative coordinates and replay vector strokes after rotation.
    function positionY(point) {
      const block = blocks[point.block];
      return block ? (block.top + point.offset * block.height) * canvas.height : point.y * canvas.height;
    }
    function segment(tool, a, b) {
      const scale = canvas.width / referenceWidth;
      ctx.globalCompositeOperation = tool === 'erase' ? 'destination-out' :
        tool === 'mark' ? 'destination-over' : 'source-over';
      ctx.strokeStyle = tool === 'mark' ? '#ffe284' : '#194bba';
      ctx.lineCap = 'round';
      ctx.lineWidth = scale * (tool === 'erase' ? 24 : tool === 'mark' ? 15 : 1.2 + 2 * b.pressure);
      ctx.beginPath();
      ctx.moveTo(a.x * canvas.width, positionY(a));
      ctx.lineTo(b.x * canvas.width, positionY(b));
      ctx.stroke();
    }

    function hasPixels() {
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) return true;
      return false;
    }

    function replay() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const item of history) {
        if (item.tool === 'clear') ctx.clearRect(0, 0, canvas.width, canvas.height);
        else item.points.forEach((point, i, list) => segment(item.tool, list[i-1] || point, point));
      }
      visible = hasPixels();
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      if (!referenceWidth) {
        referenceWidth = rect.width;
        // Keep the proportions of the student's handwriting when switching orientations.
        if (pad) target.style.aspectRatio = rect.width + ' / ' + rect.height;
      }
      const ratio = Math.min(window.devicePixelRatio || 1, 2, 3072/Math.max(rect.width,rect.height),
        Math.sqrt(3000000 / (rect.width * rect.height)));
      const width = Math.round(rect.width * ratio), height = Math.round(rect.height * ratio);
      const next = anchors.map(el => {
        const line = el.getBoundingClientRect();
        return {top:(line.top - rect.top)/rect.height, height:line.height/rect.height};
      });
      const moved = next.some((b,i) => b.top !== blocks[i]?.top || b.height !== blocks[i]?.height);
      blocks = next;
      if (!moved && canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      replay();
    }

    function sample(event) {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const points = stroke.points;
      const batch = event.getCoalescedEvents?.();
      for (const point of batch?.length ? batch : [event]) {
        const p = {
          x:(point.clientX - rect.left) / rect.width,
          y:(point.clientY - rect.top) / rect.height,
          pressure:point.pointerType === 'pen' ? point.pressure || 0.35 : 0.5
        };
        if (blocks.length) {
          let i = blocks.length-1;
          while (i && p.y < blocks[i].top-0.012) i--;
          p.block = i;
          p.offset = (p.y - blocks[i].top) / blocks[i].height;
        }
        const last = points[points.length - 1];
        if (last && p.x === last.x && p.y === last.y) continue;
        segment(stroke.tool, last || p, p);
        points.push(p);
      }
    }

    function end(event) {
      if (!stroke || event.pointerId !== pointerId) return;
      if (event.type === 'pointerup') sample(event);
      visible = stroke.tool === 'erase' ? hasPixels() : visible || !!stroke.points.length;
      stroke = null;
      pointerId = null;
      changed();
    }

    canvas.onpointerdown = event => {
      if (mode === 'select' || stroke || (event.pointerType === 'touch' && !fingers.checked)) return;
      if (event.button !== 0 && event.button !== 5) return;
      event.preventDefault();
      pointerId = event.pointerId;
      canvas.setPointerCapture(pointerId);
      stroke = {tool: event.button === 5 ? 'erase' : mode, points:[]};
      history.push(stroke);
      sample(event);
    };
    canvas.onpointermove = event => {
      if (stroke && event.pointerId === pointerId) sample(event);
    };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = end;
    canvas.oncontextmenu = event => event.preventDefault();
    activate(pad ? 'pen' : 'select');
    buttons.undo.disabled = buttons.clear.disabled = true;
    resize();
    if (window.ResizeObserver) {
      observer = new ResizeObserver(resize);
      observer.observe(target);
    }
    window.addEventListener('resize', resize);

    function toPNG() {
      if (!visible || !hasPixels()) return null;
      const image = document.createElement('canvas');
      let scale = Math.min(1, 1600 / canvas.width);
      let data;
      do {
        image.width = Math.round(canvas.width * scale);
        image.height = Math.round(canvas.height * scale);
        image.getContext('2d').drawImage(canvas, 0, 0, image.width, image.height);
        data = image.toDataURL('image/png');
        scale *= 0.8;
      } while (data.length > 700000);
      image.width = image.height = 0;
      return data;
    }

    function destroy() {
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      stroke = null;
      history.length = 0;
      canvas.remove();
      canvas.width = canvas.height = 0;
      target.classList.remove('ink-target', 'ink-pad');
      if (pad) target.style.removeProperty('aspect-ratio');
      tools.remove();
    }
    return {destroy, resize, hasInk: () => visible, toPNG};
  }
  return {mount};
})();
