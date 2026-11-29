/** Entradas: tacto (dos pulgares) y teclado + ratón. Lo que se lee cada paso está en los campos públicos. */
export class Input {
  moveX = 0; moveY = 0;          // -1..1: derecha, adelante
  lookDX = 0; lookDY = 0;        // píxeles acumulados desde la última lectura
  castHeld = false;
  jump = false;
  touch = false;
  /** Con un hechizo de trazo, arrastrar mientras se lanza no gira la vista: dibuja (gestoX/Y, en píxeles). */
  drawMode = false;
  gestureX = 0; gestureY = 0;
  onSpell: (i: number) => void = () => {};
  onReset: () => void = () => {};
  onFirst: () => void = () => {};

  private keys = new Set<string>();
  private movePid = -1; private lookPid = -1;
  private ox = 0; private oy = 0; private lx = 0; private ly = 0;
  private sx = 0; private sy = 0;
  private started = false;

  constructor(canvas: HTMLCanvasElement) {
    const stick = document.getElementById('stick')!, knob = document.getElementById('knob')!;
    const R = 50;

    canvas.addEventListener('pointerdown', (e) => {
      this.first();
      if (e.pointerType === 'mouse') {
        if (document.pointerLockElement !== canvas) { canvas.requestPointerLock?.(); return; }
        if (e.button === 0) { this.castHeld = true; this.gestureX = this.gestureY = 0; }
        return;
      }
      this.touch = true;
      canvas.setPointerCapture(e.pointerId);
      if (e.clientX < window.innerWidth * 0.45 && this.movePid < 0) {
        this.movePid = e.pointerId; this.ox = e.clientX; this.oy = e.clientY;
        stick.style.display = 'block'; stick.style.left = e.clientX + 'px'; stick.style.top = e.clientY + 'px';
        knob.style.transform = '';
      } else if (this.lookPid < 0) {
        this.lookPid = e.pointerId; this.lx = e.clientX; this.ly = e.clientY;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        if (document.pointerLockElement !== canvas) return;
        if (this.drawMode && this.castHeld) { this.gestureX += e.movementX; this.gestureY += e.movementY; }
        else { this.lookDX += e.movementX; this.lookDY += e.movementY; }
        return;
      }
      if (e.pointerId === this.movePid) {
        let dx = e.clientX - this.ox, dy = e.clientY - this.oy;
        const d = Math.hypot(dx, dy);
        if (d > R) { dx *= R / d; dy *= R / d; }
        this.sx = dx / R; this.sy = -dy / R;
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
      } else if (e.pointerId === this.lookPid) {
        this.lookDX += (e.clientX - this.lx) * 2.2; this.lookDY += (e.clientY - this.ly) * 2.2;
        this.lx = e.clientX; this.ly = e.clientY;
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') { if (e.button === 0) this.castHeld = false; return; }
      if (e.pointerId === this.movePid) { this.movePid = -1; this.sx = this.sy = 0; stick.style.display = 'none'; }
      if (e.pointerId === this.lookPid) this.lookPid = -1;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Botón de lanzar: mientras se mantiene, arrastrar sobre él también gira la vista.
    const cast = document.getElementById('cast')!;
    let cpid = -1, cx = 0, cy = 0;
    cast.addEventListener('pointerdown', (e) => {
      this.first(); e.preventDefault(); cast.setPointerCapture(e.pointerId);
      cpid = e.pointerId; cx = e.clientX; cy = e.clientY; this.castHeld = true; cast.classList.add('down');
      this.gestureX = this.gestureY = 0;
    });
    cast.addEventListener('pointermove', (e) => {
      if (e.pointerId !== cpid) return;
      if (this.drawMode) { this.gestureX += e.clientX - cx; this.gestureY += e.clientY - cy; }
      else { this.lookDX += (e.clientX - cx) * 2.2; this.lookDY += (e.clientY - cy) * 2.2; }
      cx = e.clientX; cy = e.clientY;
    });
    const cup = (e: PointerEvent) => { if (e.pointerId === cpid) { cpid = -1; this.castHeld = false; cast.classList.remove('down'); } };
    cast.addEventListener('pointerup', cup); cast.addEventListener('pointercancel', cup);

    const jump = document.getElementById('jump')!;
    jump.addEventListener('pointerdown', (e) => { this.first(); e.preventDefault(); this.jump = true; });
    document.getElementById('reset')!.addEventListener('pointerdown', (e) => { e.preventDefault(); this.onReset(); });

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.first();
      this.keys.add(e.code);
      if (e.code === 'Space') { this.jump = true; e.preventDefault(); }
      if (e.code === 'KeyR') this.onReset();
      const n = /^Digit([1-9])$/.exec(e.code);
      if (n) this.onSpell(+n[1] - 1);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.castHeld = false; });
    window.addEventListener('wheel', (e) => this.onSpell(e.deltaY > 0 ? -2 : -1), { passive: true });
  }

  private first() { if (!this.started) { this.started = true; this.onFirst(); } }

  /** Mezcla palanca y teclas en moveX/moveY. Llamar una vez por paso. */
  poll() {
    const k = this.keys;
    let x = this.sx + (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let y = this.sy + (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const d = Math.hypot(x, y);
    if (d > 1) { x /= d; y /= d; }
    this.moveX = x; this.moveY = y;
  }
}
