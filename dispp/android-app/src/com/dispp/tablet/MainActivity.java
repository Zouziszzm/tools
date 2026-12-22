package com.dispp.tablet;

import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.graphics.drawable.GradientDrawable;
import android.media.MediaCodec;
import android.media.MediaFormat;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {

    private static final String HOST = "127.0.0.1";
    private static final int PORT = 3456;

    // Input packet actions (must match DisppHost.swift)
    private static final byte ACT_MOVE = 0;
    private static final byte ACT_DOWN = 1;
    private static final byte ACT_DRAG = 2;
    private static final byte ACT_UP = 3;
    private static final byte ACT_RCLICK = 4;
    private static final byte ACT_SCROLL = 5;
    private static final byte ACT_GESTURE = 6;

    // Gesture IDs (must match DisppHost.swift)
    private static final float GESTURE_SPACE_RIGHT = 1f;
    private static final float GESTURE_SPACE_LEFT = 2f;
    private static final float GESTURE_MISSION_CTRL = 3f;
    private static final float GESTURE_APP_EXPOSE = 4f;
    private static final float GESTURE_UNDO = 5f;
    private static final float GESTURE_REDO = 6f;

    // Touch modes: Active (tap=click, drag=scroll/pan, pinch=zoom, 3-finger=desktops) vs S Pen Only
    private static final int FINGER_ACTIVE = 0;
    private static final int FINGER_OFF = 1;
    private static final String[] FINGER_LABELS = {"Touch: On", "S Pen Only"};

    private MirrorTextureView mirrorView;
    private TextView statusText;
    private TextView waitingOverlay;
    private Button fingerBtn;
    private Button resetZoomBtn;
    private LinearLayout hudControls;

    private final AtomicBoolean running = new AtomicBoolean(false);
    private final ArrayBlockingQueue<byte[]> sendQueue = new ArrayBlockingQueue<>(256);

    private volatile int fingerMode = FINGER_ACTIVE;
    private volatile boolean connected = false;
    private volatile int frameCounter = 0;
    private volatile int currentFps = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemUI();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        // GPU-accelerated TextureView bound directly to Hardware H.264 MediaCodec
        mirrorView = new MirrorTextureView(this);
        root.addView(mirrorView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        waitingOverlay = new TextView(this);
        waitingOverlay.setText("Dispp USB Screen Mirror (H.264 60fps)\n\nWaiting for Mac host on USB (port 3456)…");
        waitingOverlay.setTextColor(Color.parseColor("#CBD5E1"));
        waitingOverlay.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        waitingOverlay.setGravity(Gravity.CENTER);
        waitingOverlay.setPadding(48, 48, 48, 48);
        waitingOverlay.setBackgroundColor(Color.parseColor("#0C0F16"));
        root.addView(waitingOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        // Compact floating HUD pill in top-right
        LinearLayout hudContainer = new LinearLayout(this);
        hudContainer.setOrientation(LinearLayout.HORIZONTAL);
        hudContainer.setGravity(Gravity.CENTER_VERTICAL);
        hudContainer.setPadding(dp(8), dp(6), dp(8), dp(6));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.argb(210, 21, 26, 36));
        bg.setCornerRadius(dp(12));
        bg.setStroke(dp(1), Color.parseColor("#334155"));
        hudContainer.setBackground(bg);

        hudControls = new LinearLayout(this);
        hudControls.setOrientation(LinearLayout.HORIZONTAL);
        hudControls.setGravity(Gravity.CENTER_VERTICAL);

        statusText = new TextView(this);
        statusText.setText("USB: Connecting…");
        statusText.setTextColor(Color.parseColor("#94A3B8"));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        statusText.setPadding(dp(4), 0, dp(8), 0);
        hudControls.addView(statusText);

        fingerBtn = makePillButton(FINGER_LABELS[fingerMode]);
        fingerBtn.setOnClickListener(v -> {
            fingerMode = (fingerMode + 1) % FINGER_LABELS.length;
            fingerBtn.setText(FINGER_LABELS[fingerMode]);
        });
        hudControls.addView(fingerBtn);

        resetZoomBtn = makePillButton("100%");
        resetZoomBtn.setOnClickListener(v -> mirrorView.resetZoom());
        hudControls.addView(resetZoomBtn);

        hudContainer.addView(hudControls);

        Button toggleBtn = makePillButton("⚙");
        toggleBtn.setOnClickListener(v -> hudControls.setVisibility(
                hudControls.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE
        ));
        hudContainer.addView(toggleBtn);

        FrameLayout.LayoutParams hudParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.END
        );
        hudParams.setMargins(dp(12), dp(12), dp(12), dp(12));
        root.addView(hudContainer, hudParams);

        setContentView(root);
    }

    private Button makePillButton(String text) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setPadding(dp(10), dp(6), dp(10), dp(6));
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(Color.parseColor("#1E293B"));
        gd.setCornerRadius(dp(8));
        gd.setStroke(dp(1), Color.parseColor("#334155"));
        b.setBackground(gd);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lp.setMargins(dp(4), 0, 0, 0);
        b.setLayoutParams(lp);
        return b;
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()
        ));
    }

    private void hideSystemUI() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUI();
    }

    @Override
    protected void onResume() {
        super.onResume();
        hideSystemUI();
        startNetworkLoop();
    }

    @Override
    protected void onPause() {
        super.onPause();
        running.set(false);
    }

    private void enqueueInput(byte action, float x, float y, float pressure) {
        if (!connected) return;
        ByteBuffer buf = ByteBuffer.allocate(13);
        buf.put(action);
        buf.putFloat(x);
        buf.putFloat(y);
        buf.putFloat(pressure);
        if (!sendQueue.offer(buf.array())) {
            sendQueue.poll();
            sendQueue.offer(buf.array());
        }
    }

    private void startNetworkLoop() {
        if (running.getAndSet(true)) return;

        // FPS indicator
        new Thread(() -> {
            while (running.get()) {
                try { Thread.sleep(1000); } catch (InterruptedException ignored) { break; }
                currentFps = frameCounter;
                frameCounter = 0;
                runOnUiThread(() -> {
                    if (connected) {
                        statusText.setText("H.264 • " + currentFps + " fps");
                        statusText.setTextColor(Color.parseColor("#34D399"));
                    } else {
                        statusText.setText("USB: Waiting…");
                        statusText.setTextColor(Color.parseColor("#FBBF24"));
                    }
                });
            }
        }, "dispp-fps").start();

        // Main H.264 USB TCP Receiver + Hardware MediaCodec Decoder
        new Thread(() -> {
            while (running.get()) {
                Socket socket = null;
                Thread senderThread = null;
                MediaCodec codec = null;
                Thread drainThread = null;
                int configuredW = 0;
                int configuredH = 0;

                try {
                    // Wait until TextureView surface is ready
                    while (running.get() && mirrorView.getOutputSurface() == null) {
                        Thread.sleep(30);
                    }
                    if (!running.get()) break;

                    socket = new Socket();
                    socket.connect(new InetSocketAddress(HOST, PORT), 2000);
                    socket.setTcpNoDelay(true);
                    socket.setReceiveBufferSize(64 * 1024);

                    connected = true;
                    sendQueue.clear();
                    // Keep waitingOverlay steady until the first decoded H.264 frame renders (prevents flicker!)

                    final OutputStream out = socket.getOutputStream();
                    final Socket activeSocket = socket;
                    senderThread = new Thread(() -> {
                        try {
                            while (running.get() && connected && !activeSocket.isClosed()) {
                                byte[] pkt = sendQueue.take();
                                out.write(pkt);
                                out.flush();
                            }
                        } catch (Exception ignored) {}
                    }, "dispp-sender");
                    senderThread.start();

                    DataInputStream in = new DataInputStream(new BufferedInputStream(socket.getInputStream(), 64 * 1024));
                    byte[] magic = new byte[4];
                    long ptsUs = 0;

                    while (running.get()) {
                        in.readFully(magic);
                        if (magic[0] != 0x44 || magic[1] != 0x53 || magic[2] != 0x50 || magic[3] != 0x48) {
                            throw new IOException("Invalid H.264 header");
                        }
                        int w = in.readUnsignedShort();
                        int h = in.readUnsignedShort();
                        int len = in.readInt();
                        if (len <= 0 || len > 8 * 1024 * 1024) {
                            throw new IOException("Invalid NALU size: " + len);
                        }
                        byte[] nalu = new byte[len];
                        in.readFully(nalu);

                        // Configure hardware MediaCodec on first frame or resolution change
                        if (codec == null || w != configuredW || h != configuredH) {
                            if (drainThread != null) drainThread.interrupt();
                            if (codec != null) {
                                try { codec.stop(); codec.release(); } catch (Exception ignored) {}
                            }
                            Surface surface = mirrorView.getOutputSurface();
                            if (surface == null) continue;

                            configuredW = w;
                            configuredH = h;
                            mirrorView.setVideoSize(w, h);

                            MediaFormat fmt = MediaFormat.createVideoFormat("video/avc", w, h);
                            if (Build.VERSION.SDK_INT >= 30) {
                                fmt.setInteger(MediaFormat.KEY_LOW_LATENCY, 1);
                            }
                            fmt.setInteger(MediaFormat.KEY_PRIORITY, 0);

                            codec = MediaCodec.createDecoderByType("video/avc");
                            codec.configure(fmt, surface, null, 0);
                            codec.start();

                            final MediaCodec activeCodec = codec;
                            drainThread = new Thread(() -> {
                                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                                while (running.get() && connected) {
                                    try {
                                        int outIdx = activeCodec.dequeueOutputBuffer(info, 10_000);
                                        if (outIdx >= 0) {
                                            // Render immediately to GPU surface!
                                            activeCodec.releaseOutputBuffer(outIdx, true);
                                            frameCounter++;
                                            if (waitingOverlay.getVisibility() == View.VISIBLE) {
                                                runOnUiThread(() -> waitingOverlay.setVisibility(View.GONE));
                                            }
                                        }
                                    } catch (Exception e) {
                                        break;
                                    }
                                }
                            }, "dispp-drain");
                            drainThread.start();
                        }

                        int inIdx = codec.dequeueInputBuffer(10_000);
                        if (inIdx >= 0) {
                            ByteBuffer inBuf = codec.getInputBuffer(inIdx);
                            if (inBuf != null) {
                                inBuf.clear();
                                inBuf.put(nalu);
                                ptsUs += 16_666;
                                codec.queueInputBuffer(inIdx, 0, len, ptsUs, 0);
                            }
                        }
                    }
                } catch (Exception ignored) {
                    // Reconnect
                } finally {
                    connected = false;
                    if (senderThread != null) senderThread.interrupt();
                    if (drainThread != null) drainThread.interrupt();
                    if (codec != null) {
                        try { codec.stop(); codec.release(); } catch (Exception ignored) {}
                    }
                    if (socket != null) {
                        try { socket.close(); } catch (IOException ignored) {}
                    }
                    runOnUiThread(() -> waitingOverlay.setVisibility(View.VISIBLE));
                    try { Thread.sleep(800); } catch (InterruptedException ignored) {}
                }
            }
        }, "dispp-receiver").start();
    }

    // ── GPU TextureView: Zero-Copy H.264 Display + Exact S Pen Mapping ───────
    private class MirrorTextureView extends TextureView implements TextureView.SurfaceTextureListener {
        private volatile Surface outputSurface = null;
        private volatile int videoW = 1600;
        private volatile int videoH = 1040;

        private final RectF displayRect = new RectF();
        private final Matrix txMatrix = new Matrix();
        private volatile float zoomScale = 1f;
        private volatile float panX = 0f;
        private volatile float panY = 0f;

        private boolean stylusActive = false;
        private long lastHoverMs = 0;

        // Clean single/multi-finger gesture state
        private int activeFingerCount = 0;
        private float downX = 0, downY = 0;
        private float lastTouchX = 0, lastTouchY = 0;
        private long downTime = 0;
        private boolean singleTapCandidate = false;

        private float prevPinchDist = 0;
        private float prevMidX = 0, prevMidY = 0;
        private boolean twoFingerTapCandidate = false;
        private float twoStartMidX = 0, twoStartMidY = 0;
        private float twoStartDist = 0;
        private long twoDownTime = 0;

        private boolean threeFingerActive = false;
        private boolean threeGestureFired = false;
        private float threeStartX = 0, threeStartY = 0;
        private long threeDownTime = 0;

        public MirrorTextureView(Context ctx) {
            super(ctx);
            setSurfaceTextureListener(this);
        }

        public Surface getOutputSurface() {
            return outputSurface;
        }

        public void setVideoSize(int w, int h) {
            videoW = w;
            videoH = h;
            post(this::applyTransform);
        }

        public void resetZoom() {
            zoomScale = 1f;
            panX = 0f;
            panY = 0f;
            applyTransform();
            runOnUiThread(() -> resetZoomBtn.setText("100%"));
        }

        private void clampPan() {
            int vw = getWidth();
            int vh = getHeight();
            if (vw <= 0 || vh <= 0 || videoW <= 0 || videoH <= 0) return;
            float baseScale = Math.min((float) vw / videoW, (float) vh / videoH);
            float drawW = videoW * baseScale * zoomScale;
            float drawH = videoH * baseScale * zoomScale;
            float maxPanX = Math.max(0f, (drawW - vw) / 2f);
            float maxPanY = Math.max(0f, (drawH - vh) / 2f);
            panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
            panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
        }

        private void applyTransform() {
            int vw = getWidth();
            int vh = getHeight();
            if (vw <= 0 || vh <= 0 || videoW <= 0 || videoH <= 0) return;

            clampPan();
            float baseScale = Math.min((float) vw / videoW, (float) vh / videoH);
            float drawW = videoW * baseScale * zoomScale;
            float drawH = videoH * baseScale * zoomScale;
            float left = (vw - drawW) / 2f + panX;
            float top = (vh - drawH) / 2f + panY;
            displayRect.set(left, top, left + drawW, top + drawH);

            txMatrix.reset();
            txMatrix.setScale(drawW / vw, drawH / vh);
            txMatrix.postTranslate(left, top);
            setTransform(txMatrix);
        }

        private float[] toNormalizedMac(float vx, float vy) {
            if (displayRect.width() <= 0 || displayRect.height() <= 0) return null;
            float nx = (vx - displayRect.left) / displayRect.width();
            float ny = (vy - displayRect.top) / displayRect.height();
            if (nx < 0f || nx > 1f || ny < 0f || ny > 1f) return null;
            return new float[]{nx, ny};
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            applyTransform();
        }

        @Override
        public boolean onGenericMotionEvent(MotionEvent event) {
            int tool = event.getToolType(0);
            if ((tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER)
                    && event.getActionMasked() == MotionEvent.ACTION_HOVER_MOVE) {
                long now = System.currentTimeMillis();
                if (now - lastHoverMs >= 8) {
                    lastHoverMs = now;
                    float[] pt = toNormalizedMac(event.getX(), event.getY());
                    if (pt != null) enqueueInput(ACT_MOVE, pt[0], pt[1], 0f);
                }
                return true;
            }
            return super.onGenericMotionEvent(event);
        }

        @Override
        public boolean onTouchEvent(MotionEvent event) {
            int action = event.getActionMasked();
            int tool = event.getToolType(0);
            boolean isStylus = (tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER);

            // 1. S Pen -> direct native Mac cursor/pen control
            if (isStylus) {
                float[] pt = toNormalizedMac(event.getX(), event.getY());
                float pressure = Math.max(0.05f, Math.min(1f, event.getPressure()));

                if (action == MotionEvent.ACTION_DOWN) {
                    stylusActive = true;
                    if (pt != null) {
                        boolean sideButton = (event.getButtonState() & MotionEvent.BUTTON_STYLUS_PRIMARY) != 0;
                        enqueueInput(sideButton ? ACT_RCLICK : ACT_DOWN, pt[0], pt[1], pressure);
                    }
                    return true;
                } else if (action == MotionEvent.ACTION_MOVE && stylusActive) {
                    if (pt != null) enqueueInput(ACT_DRAG, pt[0], pt[1], pressure);
                    return true;
                } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    stylusActive = false;
                    if (pt != null) enqueueInput(ACT_UP, pt[0], pt[1], 0f);
                    else enqueueInput(ACT_UP, 0.5f, 0.5f, 0f);
                    return true;
                }
                return true;
            }

            // 2. Palm rejection: ignore all finger/palm touches while stylus is active or in S Pen Only mode
            if (stylusActive || fingerMode == FINGER_OFF) return true;

            int count = event.getPointerCount();

            // 3. 3-finger Mac Desktop & Mission Control gestures
            if (action == MotionEvent.ACTION_POINTER_DOWN && count == 3) {
                threeFingerActive = true;
                threeGestureFired = false;
                singleTapCandidate = false;
                twoFingerTapCandidate = false;
                threeDownTime = System.currentTimeMillis();
                threeStartX = (event.getX(0) + event.getX(1) + event.getX(2)) / 3f;
                threeStartY = (event.getY(0) + event.getY(1) + event.getY(2)) / 3f;
                prevPinchDist = 0f;
                return true;
            }
            if (threeFingerActive) {
                if (action == MotionEvent.ACTION_MOVE && !threeGestureFired && count >= 3) {
                    float cx = (event.getX(0) + event.getX(1) + event.getX(2)) / 3f;
                    float cy = (event.getY(0) + event.getY(1) + event.getY(2)) / 3f;
                    float dx = cx - threeStartX;
                    float dy = cy - threeStartY;
                    float threshold = dp(65);
                    if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy) * 1.3f) {
                        enqueueInput(ACT_GESTURE, dx < 0 ? GESTURE_SPACE_RIGHT : GESTURE_SPACE_LEFT, 0f, 0f);
                        threeGestureFired = true;
                    } else if (Math.abs(dy) > threshold && Math.abs(dy) > Math.abs(dx) * 1.3f) {
                        enqueueInput(ACT_GESTURE, dy < 0 ? GESTURE_MISSION_CTRL : GESTURE_APP_EXPOSE, 0f, 0f);
                        threeGestureFired = true;
                    }
                } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                    if (!threeGestureFired && (System.currentTimeMillis() - threeDownTime) < 280) {
                        enqueueInput(ACT_GESTURE, GESTURE_REDO, 0f, 0f);
                    }
                    threeFingerActive = false;
                    threeGestureFired = false;
                }
                return true;
            }

            // 4. Unified smooth 1-finger & 2-finger controls
            if (action == MotionEvent.ACTION_DOWN) {
                activeFingerCount = 1;
                downX = event.getX();
                downY = event.getY();
                lastTouchX = downX;
                lastTouchY = downY;
                downTime = System.currentTimeMillis();
                singleTapCandidate = true;
            } else if (action == MotionEvent.ACTION_POINTER_DOWN && count == 2) {
                activeFingerCount = 2;
                singleTapCandidate = false;
                prevPinchDist = spacing(event);
                prevMidX = (event.getX(0) + event.getX(1)) / 2f;
                prevMidY = (event.getY(0) + event.getY(1)) / 2f;
                twoStartDist = prevPinchDist;
                twoStartMidX = prevMidX;
                twoStartMidY = prevMidY;
                twoDownTime = System.currentTimeMillis();
                twoFingerTapCandidate = true;
            } else if (action == MotionEvent.ACTION_MOVE) {
                if (count == 2 && prevPinchDist > 10f) {
                    float dist = spacing(event);
                    float midX = (event.getX(0) + event.getX(1)) / 2f;
                    float midY = (event.getY(0) + event.getY(1)) / 2f;

                    if (Math.abs(dist - twoStartDist) > dp(14) || Math.hypot(midX - twoStartMidX, midY - twoStartMidY) > dp(14)) {
                        twoFingerTapCandidate = false;
                    }

                    if (!twoFingerTapCandidate) {
                        // Focal-point pinch-zoom: keeps the exact pixel between your fingers anchored!
                        float oldScale = zoomScale;
                        float factor = dist / prevPinchDist;
                        zoomScale = Math.max(1f, Math.min(4f, zoomScale * factor));
                        if (zoomScale < 1.03f) {
                            zoomScale = 1f;
                            panX = 0f;
                            panY = 0f;
                        } else {
                            float ratio = zoomScale / oldScale;
                            float cx = getWidth() / 2f;
                            float cy = getHeight() / 2f;
                            panX = (midX - cx) * (1f - ratio) + panX * ratio + (midX - prevMidX);
                            panY = (midY - cy) * (1f - ratio) + panY * ratio + (midY - prevMidY);
                        }
                        applyTransform();
                        final int pct = Math.round(zoomScale * 100);
                        runOnUiThread(() -> resetZoomBtn.setText(pct + "%"));
                    }
                    prevPinchDist = dist;
                    prevMidX = midX;
                    prevMidY = midY;
                } else if (count == 1 && activeFingerCount == 1) {
                    float x = event.getX();
                    float y = event.getY();
                    float dx = x - lastTouchX;
                    float dy = y - lastTouchY;
                    if (Math.hypot(x - downX, y - downY) > dp(10)) {
                        singleTapCandidate = false;
                    }
                    if (!singleTapCandidate) {
                        if (zoomScale > 1.01f) {
                            // Zoomed in: pan the zoomed view smoothly
                            panX += dx;
                            panY += dy;
                            applyTransform();
                        } else {
                            // At 100%: scroll the Mac PDF smoothly
                            if (Math.abs(dx) > 0.5f || Math.abs(dy) > 0.5f) {
                                enqueueInput(ACT_SCROLL, dx * 1.4f, dy * 1.4f, 0f);
                            }
                        }
                    }
                    lastTouchX = x;
                    lastTouchY = y;
                }
            } else if (action == MotionEvent.ACTION_POINTER_UP) {
                // Smooth handoff when lifting 1 of 2 fingers so view NEVER jumps!
                if (count == 2) {
                    int liftedIdx = event.getActionIndex();
                    int remainIdx = (liftedIdx == 0) ? 1 : 0;
                    lastTouchX = event.getX(remainIdx);
                    lastTouchY = event.getY(remainIdx);
                    downX = lastTouchX;
                    downY = lastTouchY;
                    activeFingerCount = 1;
                    prevPinchDist = 0f;
                }
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                long elapsed = System.currentTimeMillis() - downTime;
                if (action == MotionEvent.ACTION_UP) {
                    if (twoFingerTapCandidate && (System.currentTimeMillis() - twoDownTime) < 260) {
                        enqueueInput(ACT_GESTURE, GESTURE_UNDO, 0f, 0f);
                    } else if (singleTapCandidate && elapsed < 260) {
                        // 1-finger tap -> Left-click on Mac at exact tapped spot!
                        float[] pt = toNormalizedMac(downX, downY);
                        if (pt != null) {
                            enqueueInput(ACT_DOWN, pt[0], pt[1], 0.5f);
                            enqueueInput(ACT_UP, pt[0], pt[1], 0f);
                        }
                    }
                }
                singleTapCandidate = false;
                twoFingerTapCandidate = false;
                activeFingerCount = 0;
                prevPinchDist = 0f;
            }
            return true;
        }

        private float spacing(MotionEvent e) {
            float dx = e.getX(0) - e.getX(1);
            float dy = e.getY(0) - e.getY(1);
            return (float) Math.hypot(dx, dy);
        }

        @Override
        public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
            outputSurface = new Surface(surface);
            applyTransform();
        }

        @Override
        public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
            applyTransform();
        }

        @Override
        public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
            if (outputSurface != null) {
                outputSurface.release();
                outputSurface = null;
            }
            return true;
        }

        @Override
        public void onSurfaceTextureUpdated(SurfaceTexture surface) {}
    }
}
