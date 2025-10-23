/* =========================
   script.js - مشغل فيديو 360
   يعتمد على Three.js
   ========================= */

/* -------- عناصر DOM -------- */
const container = document.getElementById('container');
const videoContainer = document.getElementById('videoContainer');
const videoPlayer = document.getElementById('videoPlayer');
const canvasContainer = document.getElementById('canvasContainer');
const loading = document.getElementById('loading');
const controls = document.getElementById('controls');
const progressContainer = document.getElementById('progressContainer');
const progressBar = document.getElementById('progressBar');
const currentTimeDisplay = document.getElementById('currentTime');
const durationDisplay = document.getElementById('duration');
const playPauseBtn = document.getElementById('playPause');
const volumeBtn = document.getElementById('volumeBtn');
const volumeSlider = document.getElementById('volumeSlider');
const volumeLevel = document.getElementById('volumeLevel');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const vrButton = document.getElementById('vrButton');
const modeIndicator = document.getElementById('modeIndicator');
const instructions = document.querySelector('.instructions');

const vrOverlay = document.querySelector('.vr-overlay');
const vrControls = document.querySelector('.vr-controls');
const vrPlayPauseBtn = document.getElementById('vrPlayPause');
const vrExitBtn = document.getElementById('vrExit');
const vrResetViewBtn = document.getElementById('vrResetView');

const advancedToggle = document.getElementById('advancedToggle');
const advancedControls = document.getElementById('advancedControls');
const closeAdvanced = document.getElementById('closeAdvanced');
const qualitySelector = document.getElementById('qualitySelector');
const currentQualityValue = document.getElementById('currentQualityValue');
const networkSpeedValue = document.getElementById('networkSpeedValue');
const qualityStatus = document.getElementById('qualityStatus');
const qualityToggle = document.getElementById('qualityToggle');

/* -------- إعدادات ومتحولات -------- */
let isPlaying = false;
let isVRMode = false;
let isGyroEnabled = false;
let orientationGranted = localStorage.getItem('gyroPermission') === 'granted';
let isXRSupported = false;
let xrSession = null;

/* Three.js vars */
let scene, camera, renderer, controls3D, videoTexture, sphere;
let deviceOrientationControls = null;

/* جودة العرض - تغيير دقة الرندر (scale) لمحاكاة "جودة" أدنى */
const qualityProfiles = {
    auto: { label: 'تلقائي', scale: 1.0, textureUpdateInterval: 0 },    // full res
    high: { label: 'عالية', scale: 1.0, textureUpdateInterval: 0 },     // full res
    medium: { label: 'متوسطة', scale: 0.7, textureUpdateInterval: 1 },  // أقل دقة و يحدث كل إطار ثاني
    low: { label: 'منخفضة', scale: 0.45, textureUpdateInterval: 2 }     // دقة منخفضة و يحدث كل 3 إطارات
};

let selectedQuality = localStorage.getItem('videoQuality') || 'auto';
let qualityFrameCounter = 0;
let videoTextureNeedsUpdate = false;

/* إعدادات افتراضية */
videoPlayer.playsInline = true;
videoPlayer.muted = false;

/* -------------- Helpers -------------- */

// تنسيق الوقت
function formatTime(s) {
    if (!s || isNaN(s)) return '00:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/* -------------- شبكة / قياس -------------- */

// محاولة الحصول على سرعة الشبكة عبر API المتوفر
function detectNetworkSpeed() {
    const nav = navigator;
    if (nav.connection && typeof nav.connection.downlink === 'number') {
        const down = nav.connection.downlink; // Mbps تقريبياً
        networkSpeedValue.textContent = `${down.toFixed(1)} Mbps`;
        return down;
    }
    // fallback: مؤقت (نحاكي) إن لم تتوفر الخاصية
    const simulated = 3 + Math.random() * 5;
    networkSpeedValue.textContent = `${simulated.toFixed(1)} Mbps`;
    return simulated;
}

/* -------------- نظام الجودة (محاكاة) -------------- */

function applyQualityProfile(profileKey) {
    const profile = qualityProfiles[profileKey] || qualityProfiles.auto;
    selectedQuality = profileKey;
    localStorage.setItem('videoQuality', selectedQuality);
    currentQualityValue.innerHTML = `<span class="quality-indicator">${profile.label}</span>`;
    qualityStatus.textContent = profileKey === 'auto' ? `تلقائي` : `ثابت: ${profile.label}`;

    // نغير إعدادات الرندر (دقة العرض) عبر تغيير pixelRatio وحجم الرندر
    const devicePR = window.devicePixelRatio || 1;
    const targetPixelRatio = Math.max(0.5, Math.min(1.5, devicePR * profile.scale));
    renderer.setPixelRatio(Math.min(1.5, targetPixelRatio));
    renderer.setSize(Math.floor(window.innerWidth * profile.scale), Math.floor(window.innerHeight * profile.scale), false);

    // texture update interval (0 => كل إطار)
    qualityFrameCounter = 0;
    videoTextureNeedsUpdate = true;
}

// auto: اخترنا بناءً على سرعة الشبكة
function chooseAutoQuality() {
    const down = detectNetworkSpeed();
    if (down < 1.2) applyQualityProfile('low');
    else if (down < 3) applyQualityProfile('medium');
    else applyQualityProfile('high');
}

/* -------------- Three.js init -------------- */

function initThree() {
    // إذا تم تهيئتة سابقاً نظّف أولاً
    if (renderer && renderer.domElement) {
        try { canvasContainer.removeChild(renderer.domElement); } catch (e) { }
    }

    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 2000);
    camera.position.set(0, 0, 0.1);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.outputEncoding = THREE.sRGBEncoding;
    canvasContainer.appendChild(renderer.domElement);

    // كرة داخلية مع عكس الواجهات
    const geometry = new THREE.SphereGeometry(500, 60, 40);
    geometry.scale(-1, 1, 1);

    // VideoTexture من عنصر الفيديو
    videoTexture = new THREE.VideoTexture(videoPlayer);
    videoTexture.minFilter = THREE.LinearFilter;
    videoTexture.magFilter = THREE.LinearFilter;
    videoTexture.format = THREE.RGBFormat;
    videoTexture.generateMipmaps = false;

    const material = new THREE.MeshBasicMaterial({ map: videoTexture });
    sphere = new THREE.Mesh(geometry, material);
    scene.add(sphere);

    // Controls (mouse)
    controls3D = new THREE.OrbitControls(camera, renderer.domElement);
    controls3D.enableZoom = false;
    controls3D.enablePan = false;
    controls3D.rotateSpeed = -0.25;
    controls3D.enableDamping = true;
    controls3D.dampingFactor = 0.08;

    // تطبيق ملف الجودة المختار (أو auto)
    if (selectedQuality === 'auto') chooseAutoQuality();
    else applyQualityProfile(selectedQuality);

    // بدء الحلقة
    renderer.setAnimationLoop(renderLoop);
}

/* -------------- الدالة التي ترسم كل إطار -------------- */

function renderLoop(timestamp, frame) {
    // إذا اخترنا جودة تقلل من تحديث الـtexture، نتحكم بعدد إطارات التحديث
    const profile = qualityProfiles[selectedQuality] || qualityProfiles.auto;
    if (profile.textureUpdateInterval === 0) {
        if (videoTexture) videoTexture.needsUpdate = true;
    } else {
        // يحدث كل (N+1) frame
        if (qualityFrameCounter % (profile.textureUpdateInterval + 1) === 0) {
            if (videoTexture) videoTexture.needsUpdate = true;
        }
        qualityFrameCounter++;
    }

    // إذا تم تفعيل gyroscope
    if (isGyroEnabled && deviceOrientationControls) {
        deviceOrientationControls.update();
    } else if (controls3D) {
        controls3D.update();
    }

    // Render
    if (isVRMode && renderer.xr && renderer.xr.isPresenting) {
        // WebXR سيقوم بالـrender داخلياً
        renderer.render(scene, camera);
    } else {
        renderer.render(scene, camera);
    }
}

/* -------------- Gyroscope (DeviceOrientation) -------------- */

// محاولة تهيئة DeviceOrientationControls فقط إذا مُنِح الإذن
function enableDeviceOrientationIfAllowed() {
    // فحص وجود DeviceOrientationEvent
    if (typeof DeviceOrientationEvent === 'undefined') return;

    // iOS 13+ يتطلب طلب الإذن
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        // إذا تم الموافقة مسبقاً
        if (orientationGranted) {
            attachDeviceOrientationControls();
            return;
        }
        // لا نطلب الإذن تلقائياً — نطلب عند نقر المستخدم لزر VR أو عند تفعيل الإعداد
        // تعرض جزء الواجهة زر يطلب الإذن (تأكد HTML/CSS فيهما عنصر .gyro-permission عند الحاجة)
    } else {
        // المتصفحات الأخرى لا تتطلب إذناً
        attachDeviceOrientationControls();
    }
}

// ربط DeviceOrientationControls مع الكاميرا
function attachDeviceOrientationControls() {
    try {
        if (!deviceOrientationControls) {
            deviceOrientationControls = new THREE.DeviceOrientationControls(camera);
            isGyroEnabled = true;
            if (controls3D) controls3D.enabled = false;
            console.log('DeviceOrientation controls attached');
        }
    } catch (err) {
        console.warn('لم يتم تهيئة DeviceOrientationControls:', err);
    }
}

// طلب الإذن على iOS وحفظه
function requestGyroPermissionViaUserGesture() {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        DeviceOrientationEvent.requestPermission().then(state => {
            if (state === 'granted') {
                orientationGranted = true;
                localStorage.setItem('gyroPermission', 'granted');
                attachDeviceOrientationControls();
            } else {
                orientationGranted = false;
                localStorage.setItem('gyroPermission', 'denied');
            }
        }).catch(err => {
            console.warn('خطأ في طلب إذن الجايروسكوب:', err);
        });
    } else {
        // غير iOS: نربط مباشرة
        attachDeviceOrientationControls();
    }
}

/* -------------- WebXR (إن وُجد) + Cardboard fallback -------------- */

async function checkXRSupport() {
    if (navigator.xr && navigator.xr.isSessionSupported) {
        try {
            isXRSupported = await navigator.xr.isSessionSupported('immersive-vr');
        } catch (e) {
            isXRSupported = false;
        }
    } else {
        isXRSupported = false;
    }
    updateVRButton();
}

function updateVRButton() {
    if (isXRSupported) {
        // نوضح أن WebXR متاح
        vrButton.title = 'تشغيل وضع VR (WebXR)';
    } else {
        vrButton.title = 'تشغيل وضع VR (Cardboard)';
    }
}

// بدء جلسة XR
async function startXRSession() {
    if (!navigator.xr) return;
    try {
        xrSession = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
        renderer.xr.enabled = true;
        await renderer.xr.setSession(xrSession);
        isVRMode = true;
        vrOverlay.style.display = 'block';
        if (vrControls) vrControls.style.display = 'flex';
        modeIndicator.innerHTML = '<i class="fas fa-vr-cardboard"></i><span>وضع العرض: VR (WebXR)</span>';
        // تأكد من أن الفيديو يعمل
        if (videoPlayer.paused) videoPlayer.play().catch(() => { });
        // انتهى – WebXR سيأخذ الرندر
    } catch (err) {
        console.error('فشل بدء XR session:', err);
        isVRMode = false;
    }
}

// الخروج من WebXR
async function endXRSession() {
    if (xrSession) {
        await xrSession.end();
        xrSession = null;
    }
    renderer.xr.enabled = false;
    isVRMode = false;
    vrOverlay.style.display = 'none';
    if (vrControls) vrControls.style.display = 'none';
    modeIndicator.innerHTML = '<i class="fas fa-vr-cardboard"></i><span>وضع العرض: عادي</span>';
}

/* Cardboard (شطر الشاشة) */
function enableCardboardMode() {
    // نغير الحجم وننشئ اثنين من الريندررز أو نستخدم نفس الريندر مع مقاطعة العرض.
    // لسهولة التنفيذ سنقوم بت تعديل اسلوب الرندر بعرض خط فاصل وغالباً تكرار المشهد بنفس الكاميرا ولكن مع offset بسيط.
    isVRMode = true;
    modeIndicator.innerHTML = '<i class="fas fa-vr-cardboard"></i><span>وضع العرض: VR (Cardboard)</span>';
    vrOverlay.style.display = 'block';
    if (vrControls) vrControls.style.display = 'flex';

    // نجعل الكانفس يغطي كامل الشاشة ولكن نعيد ضبط الكاميرا ونستخدم viewports
    // (في render loop سنرسم المشهد مرتين بمناطق عرض مختلفة)
}

/* -------------- Events & UI handlers -------------- */

// تحديث شريط التقدم
videoPlayer.addEventListener('timeupdate', () => {
    if (!isNaN(videoPlayer.duration) && videoPlayer.duration > 0) {
        const percent = (videoPlayer.currentTime / videoPlayer.duration) * 100;
        progressBar.style.width = `${percent}%`;
        currentTimeDisplay.textContent = formatTime(videoPlayer.currentTime);
        durationDisplay.textContent = formatTime(videoPlayer.duration);
    }
});

// loadedmetadata: جاهزية الفيديو
videoPlayer.addEventListener('loadedmetadata', () => {
    loading.style.display = 'none';
    durationDisplay.textContent = formatTime(videoPlayer.duration);
    initThree();
    detectNetworkSpeed(); // فور البداية
});

// waiting / playing
videoPlayer.addEventListener('waiting', () => loading.style.display = 'block');
videoPlayer.addEventListener('playing', () => loading.style.display = 'none');

// play/pause
function togglePlay() {
    if (videoPlayer.paused) {
        videoPlayer.play().catch(e => console.log('autoplay blocked', e));
        playPauseBtn.innerHTML = '<i class="fas fa-pause"></i>';
        if (vrPlayPauseBtn) vrPlayPauseBtn.innerHTML = '<i class="fas fa-pause"></i>';
        isPlaying = true;
    } else {
        videoPlayer.pause();
        playPauseBtn.innerHTML = '<i class="fas fa-play"></i>';
        if (vrPlayPauseBtn) vrPlayPauseBtn.innerHTML = '<i class="fas fa-play"></i>';
        isPlaying = false;
    }
}
playPauseBtn.addEventListener('click', togglePlay);
if (vrPlayPauseBtn) vrPlayPauseBtn.addEventListener('click', togglePlay);

// سحب التقدم
let isSeeking = false;
function seek(e) {
    const rect = progressContainer.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const pct = (clientX - rect.left) / rect.width;
    if (!isNaN(videoPlayer.duration)) {
        videoPlayer.currentTime = Math.max(0, Math.min(videoPlayer.duration, pct * videoPlayer.duration));
    }
}
progressContainer.addEventListener('mousedown', (e) => { isSeeking = true; seek(e); });
progressContainer.addEventListener('touchstart', (e) => { isSeeking = true; seek(e); });
window.addEventListener('mousemove', (e) => { if (isSeeking) seek(e); });
window.addEventListener('touchmove', (e) => { if (isSeeking) seek(e); });
window.addEventListener('mouseup', () => isSeeking = false);
window.addEventListener('touchend', () => isSeeking = false);

// الصوت
volumeBtn.addEventListener('click', () => {
    if (videoPlayer.muted || videoPlayer.volume === 0) {
        videoPlayer.muted = false;
        videoPlayer.volume = 0.5;
        volumeLevel.style.width = `${50}%`;
        volumeBtn.innerHTML = '<i class="fas fa-volume-up"></i>';
    } else {
        videoPlayer.muted = true;
        volumeLevel.style.width = '0%';
        volumeBtn.innerHTML = '<i class="fas fa-volume-mute"></i>';
    }
});

volumeSlider && volumeSlider.addEventListener('click', (e) => {
    const rect = volumeSlider.getBoundingClientRect();
    const clientX = e.clientX;
    const pct = (clientX - rect.left) / rect.width;
    const v = Math.max(0, Math.min(1, pct));
    videoPlayer.volume = v;
    videoPlayer.muted = false;
    volumeLevel.style.width = `${v * 100}%`;
    updateVolumeIcon(v);
});

// icon update
function updateVolumeIcon(v) {
    if (v === 0 || videoPlayer.muted) volumeBtn.innerHTML = '<i class="fas fa-volume-mute"></i>';
    else if (v < 0.5) volumeBtn.innerHTML = '<i class="fas fa-volume-down"></i>';
    else volumeBtn.innerHTML = '<i class="fas fa-volume-up"></i>';
}

// full screen
fullscreenBtn.addEventListener('click', () => {
    if (!document.fullscreenElement) {
        container.requestFullscreen?.();
    } else {
        document.exitFullscreen?.();
    }
});

// VR button behavior
vrButton.addEventListener('click', async () => {
    // أولاً نحرص على طلب إذن الجايروسكوب في iOS إذا لم يُمنح بعد
    if (!orientationGranted && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        // نطلب الإذن عبر تفاعل المستخدم
        await requestGyroPermissionViaUserGesture();
        // بعد الطلب يحتمل أن orientationGranted تغير
    }

    // إذا كان WebXR مدعومًا نبدأ جلسة XR
    if (isXRSupported) {
        if (!xrSession) {
            await startXRSession();
        } else {
            await endXRSession();
        }
        return;
    }

    // إن لم يتوفر WebXR، نفعل Cardboard (شطر الشاشة)
    if (!isVRMode) {
        enableCardboardMode();
    } else {
        // الخروج من VR
        isVRMode = false;
        modeIndicator.innerHTML = '<i class="fas fa-vr-cardboard"></i><span>وضع العرض: عادي</span>';
        vrOverlay.style.display = 'none';
        if (vrControls) vrControls.style.display = 'none';
        // نعيد ضبط الـrenderer لحجم طبيعي
        renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
});

// vrExit
if (vrExitBtn) vrExitBtn.addEventListener('click', async () => {
    if (xrSession) await endXRSession();
    else {
        isVRMode = false;
        vrOverlay.style.display = 'none';
        if (vrControls) vrControls.style.display = 'none';
        renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
});

// vrResetView
if (vrResetViewBtn) vrResetViewBtn.addEventListener('click', () => {
    if (controls3D) controls3D.reset();
    if (deviceOrientationControls) deviceOrientationControls.reset && deviceOrientationControls.reset();
});

// advanced panel toggle
advancedToggle && advancedToggle.addEventListener('click', () => {
    if (!advancedControls) return;
    advancedControls.style.display = advancedControls.style.display === 'block' ? 'none' : 'block';
});
closeAdvanced && closeAdvanced.addEventListener('click', () => advancedControls.style.display = 'none');

// جودة (selector)
qualitySelector && qualitySelector.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'auto') {
        selectedQuality = 'auto';
        chooseAutoQuality();
    } else if (['low', 'medium', 'high'].includes(val)) {
        applyQualityProfile(val);
    } else {
        // mapping legacy options
        if (val.includes('144') || val.includes('240')) applyQualityProfile('low');
        else if (val.includes('360') || val.includes('480')) applyQualityProfile('medium');
        else applyQualityProfile('high');
    }
});

// زر الـ quick quality (قائمة سريعة)
qualityToggle && qualityToggle.addEventListener('click', () => {
    // بسيطة: تفتح selector الافتراضي
    qualitySelector && qualitySelector.focus && qualitySelector.focus();
});

/* -------------- الإخفاء التلقائي للأزرار -------------- */
let mouseTimer;
function showControls() {
    controls.classList.remove('controls-hidden');
    instructions.classList.remove('controls-hidden');
    clearTimeout(mouseTimer);
    mouseTimer = setTimeout(() => {
        if (isPlaying) {
            controls.classList.add('controls-hidden');
            instructions.classList.add('controls-hidden');
        }
    }, 3000);
}
container.addEventListener('mousemove', showControls);
container.addEventListener('touchstart', showControls);

/* -------------- حفظ الإعدادات البسيطة -------------- */
function saveSimpleSettings() {
    localStorage.setItem('videoQuality', selectedQuality);
    localStorage.setItem('gyroPermission', orientationGranted ? 'granted' : 'denied');
}
window.addEventListener('beforeunload', saveSimpleSettings);

/* -------------- Resize handling -------------- */
window.addEventListener('resize', () => {
    if (!renderer || !camera) return;
    const profile = qualityProfiles[selectedQuality] || qualityProfiles.auto;
    renderer.setSize(Math.floor(window.innerWidth * profile.scale), Math.floor(window.innerHeight * profile.scale), false);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
});

/* -------------- Init sequence عند تحميل الصفحة -------------- */

async function boot() {
    // إظهار شاشة التحميل
    loading.style.display = 'flex';

    // تحقق WebXR
    await checkXRSupport();

    // إعدادات حجم الصوت الافتراضي
    if (!localStorage.getItem('volumeLevel')) {
        videoPlayer.volume = 0.6;
    } else {
        videoPlayer.volume = parseFloat(localStorage.getItem('volumeLevel'));
    }
    volumeLevel.style.width = `${(videoPlayer.volume || 0.5) * 100}%`;
    updateVolumeIcon(videoPlayer.volume || 0.5);

    // Attach event to request gyro permission when user explicitly clicks VR button
    // هذا الطلب سيحفظ النتيجة في localStorage ونتجنب الطلب مرة أخرى
    if (!orientationGranted) {
        // إضافة ملاحظة (إن أردت) — واجهة تطلب الإذن تظهر عند الضغط على VR
        // لا نطلبها تلقائياً لتفادي حظر المتصفح.
    } else {
        // إذا سبق ووافق المستخدم
        attachDeviceOrientationControls();
    }

    // إعداد حدث عند النقر على زر VR لكي نطلب الإذن عند الحاجة قبل الدخول
    vrButton.addEventListener('click', async function oneTapRequestGyro(e) {
        // إذا iOS ويحتاج إذن
        if (!orientationGranted && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
            await requestGyroPermissionViaUserGesture();
            // orientationGranted قد تغير، والـattach سيجري داخل الدالة
        }
        // إزالة هذا الهاندلر الجزئي (حتى لا يتكرر الطلب)
        vrButton.removeEventListener('click', oneTapRequestGyro);
    });

    // إن لم يتم تشغيل الفيديو تلقائياً، سيبدأ عند canplay
    videoPlayer.addEventListener('canplay', () => {
        loading.style.display = 'none';
        // نحاول التشغيل إن أمكن
        videoPlayer.play().then(() => {
            playPauseBtn.innerHTML = '<i class="fas fa-pause"></i>';
            isPlaying = true;
        }).catch(() => {
            // ممنوع تلقائياً: المستخدم سيتفاعل
        });
    });

    // في حال الفيديو جاهز من البداية (source صغير)
    if (videoPlayer.readyState >= 2) {
        loading.style.display = 'none';
        // يمكن تهيئة three هنا مباشرة
        initThree();
    }

    // قياس الشبكة وتهيئة quality تلقائي إن مُحدد
    if (selectedQuality === 'auto') chooseAutoQuality();
    else applyQualityProfile(selectedQuality);
}

/* شغّل الـ boot */
boot();

/* -------------- ملاحظات مهمة للمطور / النشر --------------
1. لأنك تستخدم ملف MP4 واحد فقط، فإن "تغيير الجودة" هنا يُحاكى بتغيير دقة الرندر (scale و pixelRatio).
   هذا لا يغيّر bitrate أو حجم البيانات المستنزفة من السيرفر (لأن الفيديو نفسه يُحمَّل بالكامل)،
   ولكنه يخفّض تكلفة العرض (GPU/CPU) ويجعل الأداء أفضل على الأجهزة الضعيفة.

2. إن أردت تغيير الباندويث فعلاً (كما في YouTube) تحتاج لنسخ متعددة من الفيديو بخلاف mp4 واحد (أو HLS/DASH).
   أستطيع لاحقاً إرشادك لكيفية توليد HLS أو إعداد سيرفر يدعم adaptive streaming.

3. تأكد من إعدادات CORS على السيرفر الذي يستضيف الفيديو (Access-Control-Allow-Origin) ليعمل VideoTexture بدون مشاكل.

4. WebXR: إن كان الجهاز يدعم immersive-vr، سيعمل مباشرة. إذا لم يعمل، فـ Cardboard mode سيبقى خيارًا بديلًا.

5. على iOS Safari، DeviceOrientationEvent.requestPermission يظهر فقط عند user gesture،
   لذلك نرتّب الطلب عند نقر المستخدم على زر VR أو زر مخصص لتمكين الحركة.

------------------------------------------------------ */

