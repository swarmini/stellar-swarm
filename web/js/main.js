// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Stellar Swarm — entry point: wires the modules together, sizes the canvas,
 * runs the frame loop and exposes the Fire TV bridge.
 */
window.StellarSwarm = window.StellarSwarm || {};

(function (SS) {
  'use strict';

  const MAX_FRAME_TIME = 1 / 30; // longer frames are slowed down rather than skipped

  const platform = SS.config.detectPlatform();
  const canvas = document.getElementById('game');
  const body = document.body;
  body.classList.toggle('touch', platform.touch);
  body.classList.toggle('phone', platform.phone);
  body.classList.toggle('native', platform.native);

  /* ---------- canvas sizing ---------- */

  function viewportSize() {
    const root = document.documentElement;
    let height = root.clientHeight || window.innerHeight;
    if (platform.touch) height -= parseFloat(getComputedStyle(body).paddingTop) || 0;
    return { width: root.clientWidth || window.innerWidth, height };
  }

  const layout = SS.config.createLayout(platform, viewportSize());
  const tuning = SS.config.createTuning(platform);

  function applyCanvasSize() {
    canvas.width = layout.width * layout.scale;
    canvas.height = layout.height * layout.scale;
  }

  /** Scales the canvas to the largest size that fits, keeping its aspect ratio. */
  function fitCanvas() {
    const view = viewportSize();
    if (platform.phone) {
      // the phone playfield height follows the screen (rotation, browser bars)
      const resized = SS.config.createLayout(platform, view);
      if (resized.height !== layout.height) {
        layout.height = resized.height;
        applyCanvasSize();
        if (game) game.onResize();
      }
    }
    // the same scale on both sides keeps the pixels square; rounding (never past the window) avoids a 1 px gap
    const scale = Math.min(view.width / layout.width, view.height / layout.height);
    canvas.style.width = Math.min(view.width, Math.round(layout.width * scale)) + 'px';
    canvas.style.height = Math.min(view.height, Math.round(layout.height * scale)) + 'px';
  }

  /* ---------- fullscreen ---------- */

  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function enterFullscreen() {
    if (isFullscreen() || platform.native) return;
    const root = document.documentElement;
    const request = root.requestFullscreen || root.webkitRequestFullscreen;
    if (!request) return;
    try {
      const result = request.call(root);
      if (result && result.catch) result.catch(() => {});
    } catch (err) {
      /* not allowed here (e.g. inside an iframe): stay windowed */
    }
  }

  function toggleFullscreen() {
    if (!isFullscreen()) return enterFullscreen();
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try {
      exit.call(document);
    } catch (err) {
      /* ignored */
    }
  }

  /* ---------- modules ---------- */

  const settings = new SS.Settings();
  const sound = new SS.Sound();
  sound.muted = !settings.get('audio');
  const tilt = new SS.TiltSensor();
  const input = new SS.Input({
    canvas,
    platform,
    playfieldWidth: layout.width,
    onActivity: () => sound.unlock(),
  });
  const haptics = new SS.Haptics({ input, settings, platform });
  const game = new SS.Game({ layout, tuning, input, sound, tilt, settings, haptics });
  const renderer = new SS.Renderer(canvas, layout, SS.sprites.buildSprites(), SS.config.createPrompts(platform));

  applyCanvasSize();
  fitCanvas();
  window.addEventListener('resize', fitCanvas);
  window.addEventListener('orientationchange', fitCanvas);
  document.addEventListener('fullscreenchange', fitCanvas);
  document.addEventListener('webkitfullscreenchange', fitCanvas);

  /* ---------- page chrome ---------- */

  // keyboard shortcut and button for fullscreen; starting a game also goes fullscreen
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyF') toggleFullscreen();
  });
  const fullscreenButton = document.getElementById('fullscreen');
  if (fullscreenButton) fullscreenButton.addEventListener('click', enterFullscreen);

  // on-screen buttons (phone): pause and settings
  const pauseButton = document.getElementById('pause-button');
  pauseButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    input.uiPress('ui:pause');
  });
  const dialog = new SS.SettingsDialog({
    settings,
    tilt,
    sound,
    haptics,
    onOpen: () => game.pause(),
    onClose: () => tilt.calibrate(),
  });
  document.getElementById('settings-button').addEventListener('click', () => dialog.open());

  // iOS grants motion access only from touchend/click handlers
  if (platform.touch) {
    const startTilt = () => {
      if (settings.get('tilt')) tilt.start();
    };
    canvas.addEventListener('touchend', startTilt);
    canvas.addEventListener('click', startTilt);
    if (!tilt.needsPermission && settings.get('tilt')) tilt.start();
  }

  // help panel shows controller status; it hides during play
  const padStatus = document.getElementById('pad-status');
  const PAD_STATUS = [
    'No controller: press any button on your controller to connect it.',
    '1 controller connected.',
    '2 controllers connected: the first is player 1, the second player 2.',
  ];
  input.onPadCountChange = (count) => {
    if (padStatus) padStatus.textContent = PAD_STATUS[Math.min(count, 2)];
  };

  let wasPlaying = false;
  function updatePageState() {
    body.classList.toggle('in-game', game.isInGame());
    const playing = game.isInGame() && !game.paused;
    if (playing === wasPlaying) return;
    wasPlaying = playing;
    body.classList.toggle('playing', playing);
    if (playing && !platform.touch) enterFullscreen();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) game.pause();
  });

  /* ---------- Fire TV / Android bridge ---------- */

  /** Called by the Android wrapper: nativeKey('left'|'right'|'up'|'down'|'fire'|'start', down, player). */
  window.nativeKey = (action, down, player) => input.nativeKey(action, down, player);
  /** Back button: pause during a game, otherwise the wrapper closes the app. */
  window.nativeIsInGame = () => game.isInGame();

  // hosted page: reload into a newer deployment when back on the title screen
  const updater = new SS.Updater(() => dialog.isOpen || (game.isInGame() && game.mode !== SS.MODE.OVER));

  /* ---------- main loop ---------- */

  let last = 0;
  function frame(now) {
    const dt = last ? Math.min(MAX_FRAME_TIME, (now - last) / 1000) : 0;
    last = now;
    input.beginFrame();
    if (!dialog.isOpen) game.update(dt);
    input.endFrame();
    renderer.draw(game);
    updatePageState();
    updater.tick();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // exposed for automated tests and debugging
  SS.app = { game, input, tilt, settings, layout, tuning, platform };
})(window.StellarSwarm);
