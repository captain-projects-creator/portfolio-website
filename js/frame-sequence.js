/**
 * FrameSequence — scroll-driven canvas image-sequence renderer.
 * - Prioritised, progressive loading (first frames first, then outward from the playhead)
 * - Draws the nearest loaded frame so the canvas is never blank
 * - Smoothly eases toward the target frame with requestAnimationFrame
 * - Only renders while the owning section is near the viewport
 */
(function (global) {
  'use strict';

  function FrameSequence(opts) {
    this.canvas = opts.canvas;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    this.count = opts.count;
    this.src = opts.src;               // (index:number) => url
    this.focusX = opts.focusX || function () { return 0.5; }; // (progress, viewportAspect) => 0..1
    this.bg = opts.bg || '#f4f1ec';
    this.ease = opts.ease == null ? 0.18 : opts.ease;
    this.onFirstFrame = opts.onFirstFrame || function () {};

    this.images = new Array(this.count);
    this.state = new Uint8Array(this.count); // 0 idle, 1 loading, 2 ok, 3 failed
    this.current = 0;
    this.target = 0;
    this.progress = 0;
    this.lastDrawn = -1;
    this.lastFocus = -1;
    this.raf = 0;
    this.started = false;
    this.maxParallel = 6;
    this.inFlight = 0;
    this.destroyed = false;

    this._tick = this._tick.bind(this);
    this.resize();
  }

  FrameSequence.prototype.start = function () {
    if (this.started) return;
    this.started = true;
    // Priority: first 8 frames, then the rest.
    this._pump();
  };

  FrameSequence.prototype._nextToLoad = function () {
    var head = Math.round(this.target);
    for (var d = 0; d < this.count; d++) {
      var a = head + d, b = head - d;
      if (a < this.count && this.state[a] === 0) return a;
      if (b >= 0 && this.state[b] === 0) return b;
    }
    return -1;
  };

  FrameSequence.prototype._pump = function () {
    var self = this;
    while (!this.destroyed && this.inFlight < this.maxParallel) {
      var i = this._nextToLoad();
      if (i < 0) return;
      this._load(i, function () { self._pump(); });
    }
  };

  FrameSequence.prototype._load = function (i, done) {
    var self = this;
    var img = new Image();
    img.decoding = 'async';
    this.state[i] = 1;
    this.inFlight++;
    var finish = function (ok) {
      self.inFlight--;
      self.state[i] = ok ? 2 : 3;
      if (ok) {
        self.images[i] = img;
        if (i === 0) self.onFirstFrame();
        // Redraw if this frame is closer to the playhead than what is shown.
        var want = Math.round(self.current);
        if (Math.abs(i - want) < Math.abs(self.lastDrawn - want) || self.lastDrawn < 0) {
          self.lastDrawn = -1;
          self.draw();
        }
      }
      done();
    };
    img.onload = function () {
      if (img.decode) img.decode().then(function () { finish(true); }, function () { finish(true); });
      else finish(true);
    };
    img.onerror = function () { finish(false); };
    img.src = this.src(i);
  };

  FrameSequence.prototype._nearestLoaded = function (i) {
    if (this.state[i] === 2) return i;
    for (var d = 1; d < this.count; d++) {
      if (i - d >= 0 && this.state[i - d] === 2) return i - d;
      if (i + d < this.count && this.state[i + d] === 2) return i + d;
    }
    return -1;
  };

  FrameSequence.prototype.resize = function () {
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    var r = this.canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(r.width * dpr));
    var h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.ctx.imageSmoothingEnabled = true;
      this.ctx.imageSmoothingQuality = 'high';
    }
    this.lastDrawn = -1;
    this.draw();
  };

  FrameSequence.prototype.draw = function () {
    var want = Math.max(0, Math.min(this.count - 1, Math.round(this.current)));
    var idx = this._nearestLoaded(want);
    if (idx < 0) return;
    var cw = this.canvas.width, ch = this.canvas.height;
    var focus = this.focusX(this.progress, cw / ch);
    if (idx === this.lastDrawn && Math.abs(focus - this.lastFocus) < 0.0005) return;

    var img = this.images[idx];
    var nw = img.naturalWidth, nh = img.naturalHeight;
    var portrait = cw / ch < 0.9;
    // Portrait: fit the frame into the upper ~64% so the full character stays visible
    // above the text sheet; otherwise cover the viewport.
    var scale = portrait ? Math.max(cw / nw, (ch * 0.64) / nh) : Math.max(cw / nw, ch / nh);
    var dw = nw * scale, dh = nh * scale;
    // Horizontal focal point keeps the character in frame on narrow screens.
    var dx = Math.min(0, Math.max(cw - dw, cw / 2 - dw * focus));
    var dy = portrait ? ch * 0.07 : (ch - dh) / 2;
    this.ctx.fillStyle = this.bg;
    this.ctx.fillRect(0, 0, cw, ch);
    if (portrait) {
      // Extend the frame's top and bottom rows so the studio floor/wall continue seamlessly.
      this.ctx.drawImage(img, 0, 0, nw, 2, dx, 0, dw, dy + 1);
      this.ctx.drawImage(img, 0, nh - 2, nw, 2, dx, dy + dh - 1, dw, ch - dy - dh + 1);
    }
    this.ctx.drawImage(img, dx, dy, dw, dh);
    this.lastDrawn = idx;
    this.lastFocus = focus;
  };

  /** progress: 0..1 */
  FrameSequence.prototype.setProgress = function (p, immediate) {
    this.progress = p;
    this.target = p * (this.count - 1);
    if (immediate) this.current = this.target;
    if (!this.raf) this.raf = requestAnimationFrame(this._tick);
  };

  FrameSequence.prototype._tick = function () {
    this.raf = 0;
    var diff = this.target - this.current;
    if (Math.abs(diff) < 0.01) this.current = this.target;
    else this.current += diff * this.ease;
    this.draw();
    if (this.current !== this.target) this.raf = requestAnimationFrame(this._tick);
    if (this.started && this.inFlight < this.maxParallel) this._pump();
  };

  FrameSequence.prototype.destroy = function () {
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.images = [];
  };

  global.FrameSequence = FrameSequence;
})(window);
