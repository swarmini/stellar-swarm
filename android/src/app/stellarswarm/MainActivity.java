/*
 * Stellar Swarm
 * Copyright (C) 2026 Mario Ruggieri
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
package app.stellarswarm;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Vibrator;
import android.util.SparseIntArray;
import android.view.InputDevice;
import android.view.InputEvent;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Fire TV / Android TV wrapper: shows the bundled game (assets/index.html) fullscreen
 * and forwards controller and remote input to it.
 *
 * On Fire TV the WebView does not receive gamepad events through the Gamepad API,
 * so input is translated here and sent to the page as
 * {@code window.nativeKey(action, down, player)}, where action is one of
 * left, right, up, down, fire, start.
 *
 * The page asks for controller rumble through {@code StellarSwarmTV.vibrate(player, ms)}.
 */
public class MainActivity extends Activity {
    /** The only page this WebView shows; anything else opens outside the app. */
    private static final String GAME_URL = "file:///android_asset/index.html";
    /** Appended to the user agent so the page knows it runs inside this wrapper. */
    private static final String USER_AGENT_TOKEN = " StellarSwarmTV";
    private static final float HAT_THRESHOLD = 0.5f;
    private static final float STICK_THRESHOLD = 0.35f;

    private WebView webView;
    /** Current horizontal stick direction per player: -1, 0 or 1. */
    private final int[] stickDirection = new int[2];
    /** Input device id to player index (0 or 1). */
    private final SparseIntArray devicePlayers = new SparseIntArray();

    @Override
    protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN, WindowManager.LayoutParams.FLAG_FULLSCREEN);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF000000);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // high score and settings
        settings.setMediaPlaybackRequiresUserGesture(false);
        // the game is an app asset, which loads without general file access
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUserAgentString(settings.getUserAgentString() + USER_AGENT_TOKEN);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new GameOnlyClient());
        webView.addJavascriptInterface(new PageBridge(), "StellarSwarmTV");
        webView.setFocusable(false); // keys go to dispatchKeyEvent, not to the page
        setContentView(webView);
        hideSystemBars();
        webView.loadUrl(GAME_URL);
    }

    /**
     * Keeps the WebView on the game: the page bridge must never be reachable from
     * another page. Web links (the source code link) open in a browser, if there is one.
     */
    private final class GameOnlyClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (url.startsWith(GAME_URL)) return false;
            if (url.startsWith("https://")) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException e) {
                    // no browser on this device: stay in the game
                }
            }
            return true;
        }
    }

    /* ---------- page bridge ---------- */

    /** Methods the page can call; they run on a WebView background thread. */
    private final class PageBridge {
        /** Rumbles every controller that belongs to the player, if it has a motor. */
        @JavascriptInterface
        public void vibrate(int player, int ms) {
            int duration = Math.max(5, Math.min(ms, 300));
            synchronized (devicePlayers) {
                for (int i = 0; i < devicePlayers.size(); i++) {
                    if (devicePlayers.valueAt(i) != player) continue;
                    InputDevice device = InputDevice.getDevice(devicePlayers.keyAt(i));
                    if (device == null) continue;
                    Vibrator vibrator = device.getVibrator();
                    if (vibrator != null && vibrator.hasVibrator()) vibrator.vibrate(duration);
                }
            }
        }
    }

    private void send(String action, boolean down, int player) {
        webView.evaluateJavascript(
                "window.nativeKey&&window.nativeKey('" + action + "'," + down + "," + player + ")", null);
    }

    private void press(String action, int player) {
        send(action, true, player);
        send(action, false, player);
    }

    /**
     * The first controller seen is player 1, the second player 2.
     * The remote and other non-gamepad devices always control player 1.
     */
    private int playerFor(InputEvent event) {
        synchronized (devicePlayers) {
            return assignPlayer(event);
        }
    }

    private int assignPlayer(InputEvent event) {
        int source = event.getSource();
        boolean gamepad = (source & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
                || (source & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
        if (!gamepad) return 0;

        int deviceId = event.getDeviceId();
        int player = devicePlayers.get(deviceId, -1);
        if (player >= 0) return player;

        boolean playerOneTaken = false;
        for (int i = devicePlayers.size() - 1; i >= 0; i--) {
            if (InputDevice.getDevice(devicePlayers.keyAt(i)) == null) { // disconnected
                devicePlayers.removeAt(i);
                continue;
            }
            if (devicePlayers.valueAt(i) == 0) playerOneTaken = true;
        }
        player = playerOneTaken ? 1 : 0;
        devicePlayers.put(deviceId, player);
        return player;
    }

    /** Controller or remote key to game action, or null if unused. */
    private static String actionFor(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_LEFT: return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "right";
            case KeyEvent.KEYCODE_DPAD_UP: return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "down";
            case KeyEvent.KEYCODE_BUTTON_A:    // bottom face button
            case KeyEvent.KEYCODE_BUTTON_X:    // left face button
            case KeyEvent.KEYCODE_BUTTON_Y:    // top face button
            case KeyEvent.KEYCODE_BUTTON_L1:
            case KeyEvent.KEYCODE_BUTTON_R1:
            case KeyEvent.KEYCODE_BUTTON_L2:
            case KeyEvent.KEYCODE_BUTTON_R2:
            case KeyEvent.KEYCODE_DPAD_CENTER: // remote select button
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_SPACE:
                return "fire";
            default:
                return null;
        }
    }

    private static boolean isStartKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_BUTTON_START    // Start / Menu / Options
                || keyCode == KeyEvent.KEYCODE_BUTTON_SELECT // Select / View / Share
                || keyCode == KeyEvent.KEYCODE_MENU
                || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE;
    }

    private static boolean isBackKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_BACK
                || keyCode == KeyEvent.KEYCODE_BUTTON_B    // right face button
                || keyCode == KeyEvent.KEYCODE_ESCAPE;
    }

    private static boolean isSystemKey(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_VOLUME_UP || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN
                || keyCode == KeyEvent.KEYCODE_VOLUME_MUTE || keyCode == KeyEvent.KEYCODE_HOME;
    }

    /* ---------- input ---------- */

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();
        boolean down = event.getAction() == KeyEvent.ACTION_DOWN;
        boolean up = event.getAction() == KeyEvent.ACTION_UP;
        boolean firstDown = down && event.getRepeatCount() == 0;

        if (isSystemKey(keyCode)) return super.dispatchKeyEvent(event);

        // Start / menu / play: start the game, or pause during play
        if (isStartKey(keyCode)) {
            if (firstDown) press("start", 0);
            return true;
        }

        // B / back: pause (or resume) during a game, quit from the title screen
        if (isBackKey(keyCode)) {
            if (up) {
                webView.evaluateJavascript("window.nativeIsInGame?window.nativeIsInGame():false",
                        new ValueCallback<String>() {
                            @Override
                            public void onReceiveValue(String inGame) {
                                if ("true".equals(inGame)) press("start", 0);
                                else finish();
                            }
                        });
            }
            return true;
        }

        String action = actionFor(keyCode);
        if (action != null) {
            int player = playerFor(event);
            if (firstDown) send(action, true, player);
            else if (up) send(action, false, player);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    /** Left stick and d-pads that Android reports as a "hat" axis. */
    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent event) {
        boolean joystick = (event.getSource() & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
        if (!joystick || event.getAction() != MotionEvent.ACTION_MOVE) return super.dispatchGenericMotionEvent(event);

        int player = playerFor(event);
        float hatX = event.getAxisValue(MotionEvent.AXIS_HAT_X);
        float stickX = event.getAxisValue(MotionEvent.AXIS_X);
        int direction = hatX < -HAT_THRESHOLD ? -1 : hatX > HAT_THRESHOLD ? 1
                : stickX < -STICK_THRESHOLD ? -1 : stickX > STICK_THRESHOLD ? 1 : 0;
        if (direction != stickDirection[player]) {
            if (stickDirection[player] < 0) send("left", false, player);
            if (stickDirection[player] > 0) send("right", false, player);
            if (direction < 0) send("left", true, player);
            if (direction > 0) send("right", true, player);
            stickDirection[player] = direction;
        }

        // d-pad up/down moves through the title menu
        float hatY = event.getAxisValue(MotionEvent.AXIS_HAT_Y);
        if (hatY < -HAT_THRESHOLD) press("up", player);
        else if (hatY > HAT_THRESHOLD) press("down", player);
        return true;
    }

    /* ---------- lifecycle ---------- */

    private void hideSystemBars() {
        webView.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    protected void onPause() {
        super.onPause();
        webView.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onDestroy() {
        webView.destroy();
        super.onDestroy();
    }
}
