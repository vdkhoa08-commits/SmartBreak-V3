"use strict";

const $ = (id) => document.getElementById(id);
const RING_CIRCUMFERENCE = 640.88;
const LOCKOUT_RING_CIRCUMFERENCE = 477.5;

let ws = null;
let toastTimer = null;
let currentView = "workspace";
let historyTimer = null;
let serverOnline = false;
let latestState = null;
let cachedProfiles = null;
let cachedHistoryEvents = [];
let timelineFilter = "highlights";
let dismissedAlertCycle = false;
let selectedPrefProfile = "standard_office";

let currentLang = localStorage.getItem("sb_user_lang") === "en" ? "en" : "vi";
let currentTheme = localStorage.getItem("sb_user_theme") === "dark" ? "dark" : "light";

const POSTURE_LABELS = {
  vi: {
    SITTING: "Đang ngồi làm việc",
    STANDING: "Đang đứng",
    WALKING: "Đang đi bộ vận động",
    NOT_WORN: "Đang tháo thiết bị",
    UNKNOWN: "Đang nhận diện tư thế",
    OFFLINE: "Đang chờ thiết bị",
  },
  en: {
    SITTING: "Sitting at desk",
    STANDING: "Standing up",
    WALKING: "Walking actively",
    NOT_WORN: "Sensor off-body",
    UNKNOWN: "Detecting posture",
    OFFLINE: "Waiting for sensor",
  },
};

const I18N = {
  vi: {
    skipToMain: "Chuyển tới nội dung chính",
    brandTagline: "Trợ lý Tư thế & Nghỉ ngơi",
    navWorkspace: "Không gian làm việc",
    navToday: "Hành trình hôm nay",
    navPreferences: "Cài đặt cá nhân",
    mobWorkspace: "Theo dõi",
    mobToday: "Hôm nay",
    mobPreferences: "Cài đặt",
    themeLight: "Sáng",
    themeDark: "Tối",
    snoozeAction: "Hoãn nhắc",
    sittingLabel: "THỜI GIAN NGỒI LIÊN TỤC",
    cycleProgressLabel: "Tiến trình chu kỳ ngồi",
    tickSoft: "Nhắc nhẹ",
    tickWarn: "Nhắc vừa",
    tickBreak: "Nghỉ vận động",
    guidanceTitle: "Gợi ý sức khỏe lúc này",
    stepsCardTitle: "Hồi phục theo cấp độ",
    recoveryStepsGoalLabel: "Bước chân hồi phục",
    stepsTodayLabel: "Tổng số bước hôm nay",
    quickModeLabel: "Chế độ làm việc",
    profStandardOffice: "Văn phòng chuẩn (30 / 45 / 60 phút)",
    profPomodoro: "Pomodoro Công thái học (20 / 25 / 30 phút)",
    profStrictFocus: "Tập trung nghiêm ngặt (25 / 35 / 45 phút)",
    profCustom: "Chế độ tùy chỉnh",
    profShowcaseActive: "Chế độ trình diễn nhanh (từ Quản trị)",
    todayBalanceTitle: "Cân bằng tư thế hôm nay",
    refreshBtn: "Làm mới",
    legendSitting: "Ngồi",
    legendStanding: "Đứng",
    legendWalking: "Đi bộ",
    legendNotWorn: "Tháo thiết bị",
    statSitting: "Thời gian ngồi",
    statStanding: "Thời gian đứng",
    statWalking: "Thời gian đi bộ",
    statBreaks: "Lần nghỉ hoàn thành",
    statCompliance: "Điểm tuân thủ",
    exportCsvBtn: "Xuất CSV",
    weeklyTrendTitle: "Xu hướng 7 ngày gần nhất",
    weeklySit: "Ngồi (phút)",
    weeklyActive: "Vận động (phút)",
    soundLockedStand: "Đứng dậy để tự tắt còi",
    timelineTitle: "Nhật ký nghỉ ngơi & vận động",
    timelineSub: "Các thay đổi tư thế và lần nghỉ được ghi nhận gần đây",
    filterBreaks: "Lần nghỉ & Nhắc nhở",
    filterAll: "Tất cả",
    retryBtn: "Thử lại",
    presetSectionTitle: "Chọn nhịp làm việc phù hợp",
    presetSectionSub: "Chọn nhanh một lịch nhắc có sẵn hoặc tự điều chỉnh số phút theo thói quen của bạn.",
    subMinuteTitle: "Đang dùng cấu hình kiểm thử nhanh",
    subMinuteDesc: "Ngưỡng cảnh báo hiện tại đang được tính theo giây từ trang Quản trị. Khi lưu tại đây, hệ thống sẽ áp dụng lại thời gian tính bằng phút.",
    presetOfficeTitle: "Văn phòng chuẩn",
    presetOfficeDesc: "Nhắc nhở nhẹ nhàng, phù hợp làm việc cả ngày.",
    presetPomodoroTitle: "Pomodoro Công thái học",
    presetPomodoroDesc: "Nghỉ ngắn điều độ, tối đa 2 lần hoãn ở Mức 1-2.",
    presetStrictTitle: "Tập trung nghiêm ngặt",
    presetStrictDesc: "Khóa màn hình ở Mức 3, chỉ tối đa 1 lần hoãn và bắt buộc đứng/đi đủ mục tiêu.",
    unitMinutesShort: "phút",
    timingSectionTitle: "Thời gian nhắc nghỉ (theo phút)",
    timingSectionSub: "Các mốc phải tăng dần từ Nhắc nhẹ đến Nghỉ vận động.",
    prefLvl1Label: "Nhắc nhẹ (phút)",
    prefLvl2Label: "Nhắc vừa (phút)",
    prefLvl3Label: "Nghỉ vận động (phút)",
    prefSnoozeLabel: "Thời gian hoãn nhắc (tối đa 15 phút)",
    recoverySummaryTitle: "Quy tắc hồi phục bắt buộc theo mức cảnh báo",
    recoverySummaryDesc: "Mức 1: Đứng/vận động 60 giây · Mức 2: Đứng 90 giây + 10 bước · Mức 3: Đứng 120 giây + 20 bước (tự tắt còi khi đứng dậy, không bỏ qua bằng thử thách).",
    comfortSectionTitle: "Thoải mái & Âm thanh",
    comfortSectionSub: "Tùy chỉnh cách SmartBreak đồng hành cùng bạn.",
    prefSoundTitle: "Âm thanh còi báo động trên loa",
    prefSoundDesc: "Phát còi báo động công suất lớn qua loa máy tính khi đến giờ nghỉ.",
    prefForceVolTitle: "Tự bật loa Windows & kéo 100% âm lượng ở Mức 3",
    prefForceVolDesc: "Vẫn hú còi kể cả khi tắt tiếng laptop, và tự trả về mức loa cũ sau khi nghỉ xong.",
    prefDesktopNotifyTitle: "Thông báo đẩy góc màn hình (Windows & Trình duyệt)",
    prefDesktopNotifyDesc: "Hiện pop-up thông báo hệ thống khi cảnh báo ngồi lâu Mức 1-3 hoặc khi hoàn thành nghỉ ngơi.",
    prefPauseTitle: "Tạm dừng khi tháo thiết bị",
    prefPauseDesc: "Không cộng giờ ngồi và không báo nhầm khi thiết bị đặt trên bàn.",
    testNotifyBtn: "Thử thông báo",
    testSoundBtn: "Thử còi báo động",
    restoreDefaultBtn: "Khôi phục mặc định",
    savePrefsBtn: "Lưu cài đặt",
    footerCopy: "SmartBreak · Trợ lý theo dõi tư thế và nhắc nhở nghỉ ngơi",
    adminLinkLabel: "Quản trị",
    fullscreenBtn: "Toàn màn hình",
    cancelBtn: "Hủy",
    soundOn: "Âm thanh: BẬT",
    soundOff: "Âm thanh: TẮT",
    soundBlocked: "Âm thanh: Nhấn để bật",
    menuAccountProfile: "Hồ sơ & Mật khẩu",
    menuSwitchAccount: "Đổi tài khoản",
    menuLogout: "Đăng xuất",
    topbarSignIn: "Đăng nhập",
    accountCardTitle: "Tài khoản cá nhân",
    profileEditTitle: "Thông tin hiển thị",
    displayNameLabel: "Họ và tên hiển thị",
    emailLabel: "Email (không bắt buộc)",
    saveProfileBtn: "Lưu hồ sơ",
    changePwTitle: "Đổi mật khẩu tài khoản",
    currentPwLabel: "Mật khẩu hiện tại",
    newPwLabel: "Mật khẩu mới (tối thiểu 6 ký tự)",
    confirmPwLabel: "Xác nhận mật khẩu mới",
    changePwBtn: "Cập nhật mật khẩu",
    guestCardTitle: "Bạn đang dùng chế độ Khách",
    guestCardDesc: "Đăng nhập hoặc tạo tài khoản để lưu riêng ngưỡng nhắc nhở, chế độ làm việc và cấu hình âm thanh cho riêng bạn.",
    createAccountCta: "Tạo tài khoản",
    views: {
      workspace: [
        "Không gian theo dõi tư thế",
        "Theo dõi thời gian ngồi liên tục và nhắc nhở vận động bảo vệ sức khỏe.",
      ],
      today: [
        "Hành trình hôm nay",
        "Tổng hợp thời gian ngồi, đứng, đi bộ và các lần nghỉ giải lao trong ngày.",
      ],
      preferences: [
        "Cài đặt cá nhân",
        "Điều chỉnh nhịp làm việc, thời gian nhắc nghỉ theo phút và âm thanh thông báo.",
      ],
    },
  },
  en: {
    skipToMain: "Skip to main content",
    brandTagline: "Posture & Active Break Companion",
    navWorkspace: "Workspace",
    navToday: "Today's Journey",
    navPreferences: "Preferences",
    mobWorkspace: "Monitor",
    mobToday: "Today",
    mobPreferences: "Settings",
    themeLight: "Light",
    themeDark: "Dark",
    snoozeAction: "Snooze",
    sittingLabel: "CONTINUOUS SITTING",
    cycleProgressLabel: "Sitting cycle progress",
    tickSoft: "Gentle nudge",
    tickWarn: "Warning",
    tickBreak: "Break due",
    guidanceTitle: "Wellness tip right now",
    stepsCardTitle: "Tiered break recovery",
    recoveryStepsGoalLabel: "Recovery steps",
    stepsTodayLabel: "Total steps today",
    quickModeLabel: "Work mode",
    profStandardOffice: "Standard Office (30 / 45 / 60 min)",
    profPomodoro: "Pomodoro Ergonomic (20 / 25 / 30 min)",
    profStrictFocus: "Strict Focus (25 / 35 / 45 min)",
    profCustom: "Custom schedule",
    profShowcaseActive: "Quick Demo Schedule (set in Admin)",
    todayBalanceTitle: "Posture balance today",
    refreshBtn: "Refresh",
    legendSitting: "Sitting",
    legendStanding: "Standing",
    legendWalking: "Walking",
    legendNotWorn: "Off-body",
    statSitting: "Sitting time",
    statStanding: "Standing time",
    statWalking: "Walking time",
    statBreaks: "Breaks completed",
    statCompliance: "Compliance score",
    exportCsvBtn: "Export CSV",
    weeklyTrendTitle: "Last 7 days trend",
    weeklySit: "Sitting (min)",
    weeklyActive: "Active (min)",
    soundLockedStand: "Stand up to auto-mute",
    timelineTitle: "Breaks & activity timeline",
    timelineSub: "Recent posture changes and confirmed breaks today",
    filterBreaks: "Breaks & Alerts",
    filterAll: "All activity",
    retryBtn: "Try again",
    presetSectionTitle: "Choose your work rhythm",
    presetSectionSub: "Pick a preset schedule or fine-tune the reminder intervals in minutes.",
    subMinuteTitle: "Quick-test schedule is active",
    subMinuteDesc: "Current thresholds are set in seconds from the Admin console. Saving here restores standard minute intervals.",
    presetOfficeTitle: "Standard Office",
    presetOfficeDesc: "Gentle reminders designed for full-day desk work.",
    presetPomodoroTitle: "Pomodoro Ergonomic",
    presetPomodoroDesc: "Frequent balanced breaks with up to 2 snoozes at Levels 1-2.",
    presetStrictTitle: "Strict Focus",
    presetStrictDesc: "Locks screen at Level 3 with 1 snooze limit; unlocked only by physical recovery.",
    unitMinutesShort: "min",
    timingSectionTitle: "Break thresholds (in minutes)",
    timingSectionSub: "Values must increase from Gentle nudge to Break due.",
    prefLvl1Label: "Gentle nudge (min)",
    prefLvl2Label: "Warning (min)",
    prefLvl3Label: "Break due (min)",
    prefSnoozeLabel: "Snooze duration (max 15 min)",
    recoverySummaryTitle: "Tiered physical recovery goals",
    recoverySummaryDesc: "Level 1: Stand/move 60s · Level 2: Move 90s + 10 steps · Level 3: Move 120s + 20 steps (alarms auto-mute while standing; cognitive skips disabled).",
    comfortSectionTitle: "Comfort & Sound",
    comfortSectionSub: "Customize how SmartBreak reminds you during the day.",
    prefSoundTitle: "Loud speaker alarm siren",
    prefSoundDesc: "Play a full-volume alarm through your computer speakers when a break is due.",
    prefForceVolTitle: "Auto-unmute Windows & boost to 100% at Level 3",
    prefForceVolDesc: "Sounds the alarm even when your laptop is muted, then restores your previous volume.",
    prefDesktopNotifyTitle: "Corner system notifications (Windows & Browser)",
    prefDesktopNotifyDesc: "Show OS/browser pop-ups on sitting alerts (Levels 1-3) and break completion.",
    prefPauseTitle: "Pause while sensor is off-body",
    prefPauseDesc: "Pause the sitting timer automatically when placed on your desk.",
    testNotifyBtn: "Test notification",
    testSoundBtn: "Test alarm sound",
    restoreDefaultBtn: "Restore defaults",
    savePrefsBtn: "Save preferences",
    footerCopy: "SmartBreak · Ergonomic posture and active break companion",
    adminLinkLabel: "Admin",
    fullscreenBtn: "Fullscreen",
    cancelBtn: "Cancel",
    soundOn: "Sound: ON",
    soundOff: "Sound: OFF",
    soundBlocked: "Sound: Click to Enable",
    menuAccountProfile: "Profile & Password",
    menuSwitchAccount: "Switch account",
    menuLogout: "Sign out",
    topbarSignIn: "Sign In",
    accountCardTitle: "Personal account",
    profileEditTitle: "Display profile",
    displayNameLabel: "Display name",
    emailLabel: "Email (optional)",
    saveProfileBtn: "Save profile",
    changePwTitle: "Change account password",
    currentPwLabel: "Current password",
    newPwLabel: "New password (at least 6 characters)",
    confirmPwLabel: "Confirm new password",
    changePwBtn: "Update password",
    guestCardTitle: "You are browsing in Guest mode",
    guestCardDesc: "Sign in or create an account to save your own break thresholds, work rhythm, and audio settings.",
    createAccountCta: "Create Account",
    views: {
      workspace: [
        "Posture & Break Monitor",
        "Track continuous sitting time and stay refreshed with timely movement breaks.",
      ],
      today: [
        "Today's Journey",
        "Review your daily sitting, standing, walking balance and break history.",
      ],
      preferences: [
        "Personal Preferences",
        "Adjust your work rhythm, break intervals in minutes, and notification sound.",
      ],
    },
  },
};

function t(key) {
  return (I18N[currentLang] && I18N[currentLang][key]) || I18N.vi[key] || key;
}

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function toast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3400);
}

function fmtTime(s) {
  s = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((v) => String(v).padStart(2, "0")).join(":");
}

function fmtFriendlyDuration(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  if (sec < 60) {
    return currentLang === "vi" ? `${sec} giây` : `${sec} sec`;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (h > 0) {
    return currentLang === "vi"
      ? (m > 0 ? `${h} giờ ${m} phút` : `${h} giờ`)
      : (m > 0 ? `${h}h ${m}m` : `${h}h`);
  }
  if (rem === 0) {
    return currentLang === "vi" ? `${m} phút` : `${m} min`;
  }
  return currentLang === "vi" ? `${m} phút ${rem} giây` : `${m}m ${rem}s`;
}

function fmtClockShort(isoStr) {
  if (!isoStr) return "";
  const parts = String(isoStr).split("T");
  if (parts.length > 1) return parts[1].slice(0, 8);
  return String(isoStr).slice(0, 8);
}

/* ---------------- THEME & LANGUAGE ---------------- */
function applyTheme(theme) {
  currentTheme = theme === "dark" ? "dark" : "light";
  localStorage.setItem("sb_user_theme", currentTheme);
  document.documentElement.setAttribute("data-theme", currentTheme);
  if ($("themeToggleText")) {
    $("themeToggleText").textContent = currentTheme === "dark" ? t("themeDark") : t("themeLight");
  }
}

function applyLanguage(lang) {
  currentLang = lang === "en" ? "en" : "vi";
  localStorage.setItem("sb_user_lang", currentLang);
  document.documentElement.lang = currentLang;
  if ($("langToggle")) {
    $("langToggle").textContent = currentLang === "vi" ? "VI" : "EN";
  }
  if ($("themeToggleText")) {
    $("themeToggleText").textContent = currentTheme === "dark" ? t("themeDark") : t("themeLight");
  }
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (I18N[currentLang][k]) el.textContent = I18N[currentLang][k];
  });
  const viewTuple = I18N[currentLang].views[currentView] || I18N[currentLang].views.workspace;
  $("viewTitle").textContent = viewTuple[0];
  $("viewSubtitle").textContent = formatViewSubtitle(currentView, viewTuple[1]);

  if (latestState) render(latestState);
  if (currentView === "today") loadHistory();
  window.dispatchEvent(new CustomEvent("sb-lang-change", { detail: { lang: currentLang } }));
}

let activeAccountUser = null;

function formatViewSubtitle(viewName, defaultText) {
  if (viewName === "workspace" && activeAccountUser && activeAccountUser.display_name) {
    return currentLang === "vi"
      ? `Xin chào, ${activeAccountUser.display_name}. ${defaultText}`
      : `Welcome, ${activeAccountUser.display_name}. ${defaultText}`;
  }
  return defaultText;
}

$("themeToggle").addEventListener("click", () => applyTheme(currentTheme === "light" ? "dark" : "light"));
$("langToggle").addEventListener("click", () => applyLanguage(currentLang === "vi" ? "en" : "vi"));

/* ---------------- NAVIGATION ---------------- */
function showView(name) {
  if (!I18N.vi.views[name]) name = "workspace";
  currentView = name;
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  document.querySelectorAll(".nav-tab, .mobile-nav-item").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
  const viewTuple = I18N[currentLang].views[name];
  $("viewTitle").textContent = viewTuple[0];
  $("viewSubtitle").textContent = formatViewSubtitle(name, viewTuple[1]);

  clearInterval(historyTimer);
  if (name === "today") {
    loadHistory();
    historyTimer = setInterval(loadHistory, 12000);
  }
  if (name === "preferences") {
    loadPreferencesForm();
  }
}

document.querySelectorAll(".nav-tab, .mobile-nav-item, [data-view-link]").forEach((a) => {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    const targetView = a.dataset.view || a.dataset.viewLink || "workspace";
    location.hash = targetView;
  });
});
window.addEventListener("hashchange", () => showView(location.hash.slice(1) || "workspace"));

/* ---------------- API HELPERS ---------------- */
async function apiJson(url, options = {}) {
  const res = await fetch(url, options);
  const rawText = await res.text();
  let data = null;
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch (e) {
    throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 120) || res.statusText}`);
  }
  if (!res.ok || (data && data.ok === false)) {
    const err = new Error((data && data.error) || `Request failed (HTTP ${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function post(url, body) {
  return apiJson(url, {
    method: "POST",
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

/* ---------------- WEB AUDIO (HIGH-VOLUME ROOM ALARM) ---------------- */
let audioCtx = null;
let audioMasterBus = null;
let sirenTimer = null;
let level2Timer = null;
let sirenMuted = false;
let lastAudioAlertLevel = 0;

function getAudioContext() {
  if (!audioCtx) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioCtor) {
      audioCtx = new AudioCtor();
      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-10, audioCtx.currentTime);
      compressor.knee.setValueAtTime(6, audioCtx.currentTime);
      compressor.ratio.setValueAtTime(12, audioCtx.currentTime);
      compressor.attack.setValueAtTime(0.002, audioCtx.currentTime);
      compressor.release.setValueAtTime(0.12, audioCtx.currentTime);

      const masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(1.0, audioCtx.currentTime);
      compressor.connect(masterGain);
      masterGain.connect(audioCtx.destination);
      audioMasterBus = compressor;
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

let screenWakeLock = null;
let mobileVibeTimer = null;
let lastVibeLevel = 0;

async function ensureScreenWakeLock() {
  if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
  if (screenWakeLock && !screenWakeLock.released) return;
  try {
    screenWakeLock = await navigator.wakeLock.request("screen");
    screenWakeLock.addEventListener("release", () => {
      screenWakeLock = null;
    });
  } catch (_) {}
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    ensureScreenWakeLock();
  }
});

function stopMobileVibration() {
  const wasActive = mobileVibeTimer !== null || lastVibeLevel !== 0;
  if (mobileVibeTimer) {
    clearInterval(mobileVibeTimer);
    mobileVibeTimer = null;
  }
  if (wasActive && typeof navigator.vibrate === "function") {
    try { navigator.vibrate(0); } catch (_) {}
  }
  lastVibeLevel = 0;
}

function syncMobileVibration(lvl, pausedByStand, suspended) {
  if (typeof navigator.vibrate !== "function") return;
  if (suspended || pausedByStand || lvl === 0) {
    stopMobileVibration();
    return;
  }
  if (lvl === lastVibeLevel) return;
  stopMobileVibration();
  lastVibeLevel = lvl;

  try {
    if (lvl === 1) {
      navigator.vibrate([180]);
    } else if (lvl === 2) {
      navigator.vibrate([250, 150, 250]);
      mobileVibeTimer = setInterval(() => {
        try { navigator.vibrate([250, 150, 250]); } catch (_) {}
      }, 1400);
    } else if (lvl >= 3) {
      navigator.vibrate([380, 120, 380]);
      mobileVibeTimer = setInterval(() => {
        try { navigator.vibrate([380, 120, 380]); } catch (_) {}
      }, 950);
    }
  } catch (_) {}
}

function unlockAudioOnGesture() {
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    ctx.resume().then(updateMuteButtonText).catch(() => {});
  }
  ensureScreenWakeLock();
}

["pointerdown", "keydown", "touchstart"].forEach((evt) => {
  document.addEventListener(evt, unlockAudioOnGesture, { passive: true });
});

function updateMuteButtonText() {
  const btn = $("lockoutMuteBtn");
  const btnText = $("muteText");
  if (!btnText) return;
  const lvl = latestState?.alert_level || 0;
  const recActive = !!(latestState?.recovery_active || latestState?.activity === "STANDING" || latestState?.activity === "WALKING");
  if (lvl >= 3 && !recActive) {
    btn?.classList.add("locked");
    btnText.textContent = t("soundLockedStand");
    return;
  }
  btn?.classList.remove("locked");
  if (sirenMuted) {
    btnText.textContent = t("soundOff");
  } else if (audioCtx && audioCtx.state !== "running") {
    btnText.textContent = t("soundBlocked");
  } else {
    btnText.textContent = t("soundOn");
  }
}

function playGentleChime() {
  if (sirenMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx || !audioMasterBus) return;
    if (ctx.state === "running") {
      [587.33, 880.0].forEach((freq, i) => {
        const start = ctx.currentTime + i * 0.12;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.55, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.32);
        osc.connect(gain);
        gain.connect(audioMasterBus);
        osc.start(start);
        osc.stop(start + 0.35);
      });
    }
    updateMuteButtonText();
  } catch (e) {}
}

function playLoudAttentionChime() {
  if (sirenMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx || !audioMasterBus) return;
    if (ctx.state === "running") {
      [1046.5, 1318.5, 1760.0].forEach((freq, i) => {
        const start = ctx.currentTime + i * 0.14;
        ["triangle", "sawtooth"].forEach((type, layerIdx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(layerIdx === 0 ? 0.65 : 0.35, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
          osc.connect(gain);
          gain.connect(audioMasterBus);
          osc.start(start);
          osc.stop(start + 0.26);
        });
      });
    }
    updateMuteButtonText();
  } catch (e) {}
}

function playLevel2Beep() {
  if (sirenMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx || !audioMasterBus) return;
    if (ctx.state === "running") {
      [0, 0.24].forEach((offset) => {
        const start = ctx.currentTime + offset;
        [1850, 2480].forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = idx === 0 ? "sawtooth" : "square";
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(idx === 0 ? 0.55 : 0.45, start);
          gain.gain.setValueAtTime(idx === 0 ? 0.55 : 0.45, start + 0.15);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.19);
          osc.connect(gain);
          gain.connect(audioMasterBus);
          osc.start(start);
          osc.stop(start + 0.2);
        });
      });
    }
    updateMuteButtonText();
  } catch (e) {}
}

function playSirenPulse(forcePlay = false) {
  if (sirenMuted && !forcePlay) return;
  try {
    const ctx = getAudioContext();
    if (!ctx || !audioMasterBus) return;
    if (ctx.state === "suspended") {
      ctx.resume().then(() => {
        if (ctx.state === "running") playSirenPulse(forcePlay);
      }).catch(() => {});
      return;
    }
    const now = ctx.currentTime;

    // Dual-oscillator high-SPL siren tuned to human ear peak sensitivity (1.5-3 kHz)
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    const gain2 = ctx.createGain();

    osc1.type = "sawtooth";
    osc1.frequency.setValueAtTime(980, now);
    osc1.frequency.exponentialRampToValueAtTime(2200, now + 0.24);
    osc1.frequency.exponentialRampToValueAtTime(1100, now + 0.52);

    osc2.type = "square";
    osc2.frequency.setValueAtTime(1960, now);
    osc2.frequency.exponentialRampToValueAtTime(2860, now + 0.24);
    osc2.frequency.exponentialRampToValueAtTime(2050, now + 0.52);

    gain1.gain.setValueAtTime(0.65, now);
    gain1.gain.setValueAtTime(0.65, now + 0.46);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.54);

    gain2.gain.setValueAtTime(0.50, now);
    gain2.gain.setValueAtTime(0.50, now + 0.46);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.54);

    osc1.connect(gain1);
    osc2.connect(gain2);
    gain1.connect(audioMasterBus);
    gain2.connect(audioMasterBus);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.56);
    osc2.stop(now + 0.56);
    updateMuteButtonText();
  } catch (e) {}
}

function startAlertAudio(enforcement, soundEnabled) {
  stopLevel2Audio();
  if (!soundEnabled || sirenMuted) {
    updateMuteButtonText();
    return;
  }
  const intervalMs = enforcement === "lockdown" ? 620 : 900;
  if (!sirenTimer) {
    playSirenPulse();
    sirenTimer = setInterval(playSirenPulse, intervalMs);
  }
}

function stopLevel2Audio() {
  if (level2Timer) {
    clearInterval(level2Timer);
    level2Timer = null;
  }
}

function stopAlertAudio() {
  stopLevel2Audio();
  if (sirenTimer) {
    clearInterval(sirenTimer);
    sirenTimer = null;
  }
}

function formatRecoveryTargetLabel(targetSec, targetSteps, lang = currentLang) {
  if (targetSteps > 0) {
    return lang === "vi"
      ? `${targetSec} giây đứng/đi bộ + ${targetSteps} bước`
      : `${targetSec}s standing/moving + ${targetSteps} steps`;
  }
  return lang === "vi"
    ? `${targetSec} giây đứng/vận động`
    : `${targetSec}s standing/moving`;
}

function syncAlertLevelAudio(s) {
  const lvl = s.alert_level || 0;
  const st = s.settings || {};
  const soundEnabled = !!st.sound_enabled;
  const suspended = !!s.lockdown_suspended;
  const pausedByRecovery = !!s.recovery_active || s.activity === "STANDING" || s.activity === "WALKING";

  syncMobileVibration(lvl, pausedByRecovery, suspended || dismissedAlertCycle);

  if (!soundEnabled || suspended || lvl === 0 || sirenMuted || pausedByRecovery) {
    if (lvl === 0) {
      lastAudioAlertLevel = 0;
      sirenMuted = false;
    }
    stopAlertAudio();
    return;
  }

  if (lvl === 1) {
    stopAlertAudio();
    if (lastAudioAlertLevel < 1) {
      playLoudAttentionChime();
    }
    lastAudioAlertLevel = 1;
  } else if (lvl === 2) {
    if (sirenTimer) {
      clearInterval(sirenTimer);
      sirenTimer = null;
    }
    if (!level2Timer) {
      playLevel2Beep();
      level2Timer = setInterval(playLevel2Beep, 2400);
    }
    lastAudioAlertLevel = 2;
  } else if (lvl >= 3) {
    const isLocalLaptopBrowser = location.hostname === "127.0.0.1" || location.hostname === "localhost";
    const serverHandlesSiren = isLocalLaptopBrowser && !!(st.force_system_volume && st.server_audio_available);
    if (dismissedAlertCycle || serverHandlesSiren) {
      stopAlertAudio();
    } else {
      startAlertAudio(st.enforcement || "gentle_modal", true);
    }
    lastAudioAlertLevel = 3;
  }
}

/* ---------------- FOCUS TRAP & DIALOG ACCESSIBILITY ---------------- */
let activeDialogEl = null;
let lastFocusedBeforeDialog = null;

function getFocusable(container) {
  return [...container.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null && !el.hidden);
}

function openDialog(el, initialFocusEl) {
  if (!el) return;
  if (!activeDialogEl) lastFocusedBeforeDialog = document.activeElement;
  activeDialogEl = el;
  el.setAttribute("aria-hidden", "false");
  setTimeout(() => {
    const target = initialFocusEl || getFocusable(el)[0];
    if (target) target.focus();
  }, 30);
}

function closeDialog(el) {
  if (!el) return;
  el.setAttribute("aria-hidden", "true");
  if (activeDialogEl === el) {
    activeDialogEl = null;
    if (lastFocusedBeforeDialog && typeof lastFocusedBeforeDialog.focus === "function") {
      lastFocusedBeforeDialog.focus();
    }
    lastFocusedBeforeDialog = null;
  }
}

document.addEventListener("keydown", (e) => {
  if (!activeDialogEl) return;
  if (e.key === "Escape") {
    if (activeDialogEl.id === "lockoutOverlay") {
      const enf = latestState?.settings?.enforcement || "gentle_modal";
      if (enf !== "lockdown") {
        dismissedAlertCycle = true;
        closeLockoutOverlay(false);
      }
    }
    return;
  }
  if (e.key === "Tab") {
    const items = getFocusable(activeDialogEl);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

/* ---------------- LEVEL 3 BREAK / LOCKDOWN OVERLAY ---------------- */
let isLockoutActive = false;

function closeLockoutOverlay(playChime = true) {
  const overlay = $("lockoutOverlay");
  if (!overlay) return;
  isLockoutActive = false;
  overlay.classList.remove("active", "strict-mode");
  stopAlertAudio();
  closeDialog(overlay);
  if (playChime && latestState?.settings?.sound_enabled) playGentleChime();
  if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
}

function updateLockout(s) {
  const lvl = s.alert_level || 0;
  const st = s.settings || {};
  const enforcement = st.enforcement || "gentle_modal";
  const recSec = s.recovery_seconds || 0;
  const targetSec = s.recovery_target_sec || st.lvl1_break_sec || 60;
  const targetSteps = s.recovery_target_steps || 0;
  const steps = s.steps_since_reset || 0;
  const recActive = !!s.recovery_active;
  const graceSec = s.recovery_grace_sec || 0;
  const snoozeLeft = s.snooze_remaining_count ?? 0;
  const snoozeMax = s.snooze_max ?? (st.max_snoozes ?? 2);
  const suspended = !!s.lockdown_suspended;
  const overlay = $("lockoutOverlay");
  const passiveBanner = $("passiveAlertBanner");

  if (lvl < 3) dismissedAlertCycle = false;

  const showBanner = !suspended && ((lvl >= 1 && lvl < 3) || (lvl >= 3 && (enforcement === "passive_banner" || dismissedAlertCycle)));
  syncAlertLevelAudio(s);
  if (passiveBanner) {
    passiveBanner.hidden = !showBanner;
    if (showBanner) {
      const goalTxt = formatRecoveryTargetLabel(targetSec, targetSteps);
      $("passiveAlertTitle").textContent = recActive
        ? (currentLang === "vi" ? `Đang hồi phục (Mức ${lvl}) · Đã tắt còi` : `Recovering (Level ${lvl}) · Alarms muted`)
        : (currentLang === "vi" ? `Nhắc nhở nghỉ ngơi (Mức ${lvl})` : `Break Reminder (Level ${lvl})`);
      if (graceSec > 0) {
        $("passiveAlertDesc").textContent = currentLang === "vi"
          ? `Bạn vừa ngồi xuống! Đứng dậy trong ${graceSec} giây để giữ tiến độ (${recSec}/${targetSec}s).`
          : `Seated again! Stand up within ${graceSec}s to keep progress (${recSec}/${targetSec}s).`;
      } else if (recActive) {
        $("passiveAlertDesc").textContent = currentLang === "vi"
          ? `Tiến độ: ${recSec}/${targetSec} giây${targetSteps > 0 ? ` · ${steps}/${targetSteps} bước` : ""}. Đứng/đi bộ cho đến khi hoàn tất.`
          : `Progress: ${recSec}/${targetSec}s${targetSteps > 0 ? ` · ${steps}/${targetSteps} steps` : ""}. Keep moving until complete.`;
      } else {
        $("passiveAlertDesc").textContent = currentLang === "vi"
          ? `Bạn đã ngồi ${fmtFriendlyDuration(s.sitting_seconds)}. Đứng dậy thực hiện ${goalTxt} (tự tắt còi khi đứng lên).`
          : `Seated for ${fmtFriendlyDuration(s.sitting_seconds)}. Stand up for ${goalTxt} (alarms auto-mute while standing).`;
      }

      const bSnooze = $("bannerSnoozeBtn");
      if (bSnooze) {
        const canSnooze = lvl >= 1 && lvl < 3 && snoozeLeft > 0 && (s.snooze_remaining_sec || 0) <= 0;
        bSnooze.hidden = lvl >= 3 || snoozeMax <= 0;
        bSnooze.disabled = !canSnooze;
        bSnooze.textContent = currentLang === "vi"
          ? `Hoãn nhắc (còn ${snoozeLeft}/${snoozeMax})`
          : `Snooze (${snoozeLeft}/${snoozeMax} left)`;
      }
    }
  }

  const shouldShowModal = !suspended && lvl >= 3 && enforcement !== "passive_banner" && !dismissedAlertCycle;

  if (shouldShowModal && overlay) {
    const isStrict = enforcement === "lockdown";
    overlay.classList.toggle("strict-mode", isStrict);
    $("lockoutFullscreenBtn").hidden = !isStrict;

    if (!isLockoutActive) {
      isLockoutActive = true;
      overlay.classList.add("active");
      sirenMuted = !st.sound_enabled;
      if (!(st.force_system_volume && st.server_audio_available) && !recActive) {
        startAlertAudio(enforcement, !!st.sound_enabled);
      } else {
        updateMuteButtonText();
      }
      openDialog(overlay, isStrict ? $("lockoutFullscreenBtn") : $("lockoutMuteBtn"));
      if (isStrict && overlay.requestFullscreen && !document.fullscreenElement) {
        overlay.requestFullscreen().catch(() => {});
      }
    }

    $("lockoutBadgeText").textContent = recActive
      ? (currentLang === "vi" ? "ĐANG HỒI PHỤC · ĐÃ TẮT CÒI TỰ ĐỘNG" : "RECOVERING · ALARMS AUTO-MUTED")
      : isStrict
        ? (currentLang === "vi" ? "TẬP TRUNG NGHIÊM NGẶT · BẮT BUỘC VẬN ĐỘNG" : "STRICT FOCUS · PHYSICAL RECOVERY REQUIRED")
        : (currentLang === "vi" ? "CẢNH BÁO MỨC 3 · HẾT LƯỢT HOÃN" : "LEVEL 3 · RECOVERY REQUIRED");

    $("lockoutTitle").textContent = recActive
      ? (currentLang === "vi" ? "Tiếp tục đứng & vận động để mở khóa" : "Keep Standing & Moving to Unlock")
      : isStrict
        ? (currentLang === "vi" ? "Tạm dừng màn hình để hồi phục" : "Screen Paused: Physical Recovery Required")
        : (currentLang === "vi" ? "Đã đến lúc đứng dậy hồi phục" : "Time for Physical Recovery");

    const goalTxt = formatRecoveryTargetLabel(targetSec, targetSteps);
    $("lockoutDesc").textContent = currentLang === "vi"
      ? `Bạn đã ngồi liên tục ${fmtFriendlyDuration(s.sitting_seconds)}. Hoàn thành ${goalTxt} để tự đặt lại đồng hồ (không thể hoãn ở Mức 3; còi tự tắt khi đứng dậy).`
      : `You have sat for ${fmtFriendlyDuration(s.sitting_seconds)}. Complete ${goalTxt} to reset automatically (snooze disabled at Level 3; alarms mute while standing).`;

    $("lockoutStepCount").textContent = `${recSec}s`;
    $("lockoutStepTarget").textContent = targetSteps > 0
      ? (currentLang === "vi" ? `/ ${targetSec}s · ${steps}/${targetSteps} bước` : `/ ${targetSec}s · ${steps}/${targetSteps} steps`)
      : `/ ${targetSec}s`;

    const timeRatio = Math.min(1, recSec / Math.max(1, targetSec));
    const stepRatio = targetSteps > 0 ? Math.min(1, steps / Math.max(1, targetSteps)) : 1;
    const progress = targetSteps > 0 ? (0.5 * timeRatio + 0.5 * stepRatio) : timeRatio;
    $("lockoutRingProgress").style.strokeDashoffset = LOCKOUT_RING_CIRCUMFERENCE * (1 - progress);
    updateMuteButtonText();

    const graceBanner = $("lockoutGraceBanner");
    if (graceBanner) {
      graceBanner.hidden = graceSec <= 0;
      if (graceSec > 0) {
        $("lockoutGraceText").textContent = currentLang === "vi"
          ? `Ngồi xuống sớm! Đứng dậy trong ${graceSec}s để giữ tiến độ (${recSec}s).`
          : `Seated early! Stand up within ${graceSec}s to keep recovery progress (${recSec}s).`;
        $("lockoutGraceFill").style.width = `${Math.max(0, Math.min(100, (graceSec / 5) * 100))}%`;
      }
    }

    const postureText = $("lockoutPostureText");
    if (graceSec > 0) {
      postureText.textContent = currentLang === "vi"
        ? `Ngồi xuống lại! Đứng dậy trong ${graceSec}s để giữ tiến độ`
        : `Seated! Stand up within ${graceSec}s to keep progress`;
    } else if (s.activity === "WALKING") {
      postureText.textContent = currentLang === "vi"
        ? `Đang đi bộ · ${recSec}/${targetSec}s${targetSteps > 0 ? ` · ${steps}/${targetSteps} bước` : ""} (đã tắt còi)`
        : `Walking · ${recSec}/${targetSec}s${targetSteps > 0 ? ` · ${steps}/${targetSteps} steps` : ""} (muted)`;
    } else if (s.activity === "STANDING") {
      postureText.textContent = currentLang === "vi"
        ? (targetSteps > 0 ? `Đang đứng (${recSec}/${targetSec}s) · Đi thêm ${Math.max(0, targetSteps - steps)} bước` : `Đang đứng (${recSec}/${targetSec}s) · Đã tắt còi`)
        : (targetSteps > 0 ? `Standing (${recSec}/${targetSec}s) · Walk ${Math.max(0, targetSteps - steps)} more steps` : `Standing (${recSec}/${targetSec}s) · Muted`);
    } else if (s.activity === "NOT_WORN") {
      postureText.textContent = currentLang === "vi" ? "Thiết bị đang tháo ra" : "Sensor off-body";
    } else {
      postureText.textContent = currentLang === "vi"
        ? "Đang ngồi: đứng dậy để tự tắt còi & bắt đầu tính giờ nghỉ"
        : "Sitting: stand up to auto-mute alarms & start recovery";
    }
  } else if (isLockoutActive) {
    closeLockoutOverlay(!suspended && lvl === 0);
  }
}

/* ---------------- WORKSPACE RENDERING ---------------- */
function setConnectionPill(s) {
  const dot = $("connectionDot");
  const text = $("connectionText");
  if (!serverOnline) {
    dot.className = "status-dot offline";
    text.textContent = currentLang === "vi" ? "Mất kết nối máy chủ" : "Server offline";
    return;
  }
  if (s && s.demo_mode) {
    dot.className = "status-dot demo";
    text.textContent = currentLang === "vi" ? "Chế độ mô phỏng" : "Simulation active";
  } else if (s && s.connected) {
    dot.className = "status-dot online";
    text.textContent = currentLang === "vi" ? "Đang theo dõi" : "Monitoring active";
  } else {
    dot.className = "status-dot";
    text.textContent = currentLang === "vi" ? "Đang chờ thiết bị" : "Waiting for sensor";
  }
}

function getProfileDisplayName(profileKey) {
  const mapVi = {
    standard_office: "Văn phòng chuẩn",
    pomodoro: "Pomodoro Công thái học",
    strict_focus: "Tập trung nghiêm ngặt",
    showcase_demo: "Trình diễn nhanh",
    custom: "Tùy chỉnh",
  };
  const mapEn = {
    standard_office: "Standard Office",
    pomodoro: "Pomodoro Ergonomic",
    strict_focus: "Strict Focus",
    showcase_demo: "Bench Demo",
    custom: "Custom",
  };
  return (currentLang === "vi" ? mapVi[profileKey] : mapEn[profileKey]) || profileKey;
}

function updateGuidance(s) {
  const head = $("coachingHeadline");
  const tip = $("coachingTip");
  const act = s.activity || "UNKNOWN";
  const lvl = s.alert_level || 0;
  const active = !!(s.connected || s.demo_mode);

  if (!active) {
    head.textContent = currentLang === "vi" ? "Sẵn sàng đồng hành cùng bạn" : "Ready when you are";
    tip.textContent = currentLang === "vi"
      ? "Hãy đeo thiết bị vào túi quần khi ngồi làm việc. SmartBreak sẽ tự động nhận diện tư thế và nhắc bạn nghỉ ngơi đúng lúc."
      : "Place your sensor in your pocket when sitting down. SmartBreak will track your posture and remind you to move on time.";
    return;
  }
  if ((s.snooze_remaining_sec || 0) > 0) {
    head.textContent = currentLang === "vi"
      ? `Đang tạm hoãn nhắc (${fmtTime(s.snooze_remaining_sec)})`
      : `Reminder snoozed (${fmtTime(s.snooze_remaining_sec)})`;
    tip.textContent = currentLang === "vi"
      ? "Tranh thủ thả lỏng vai, xoay nhẹ cổ và nhìn ra xa 6 mét trong 20 giây để giảm mỏi mắt."
      : "Take a moment to drop your shoulders and look 20 feet away for 20 seconds to rest your eyes.";
    return;
  }
  if (act === "NOT_WORN") {
    head.textContent = currentLang === "vi" ? "Thiết bị đang được tháo ra" : "Sensor is currently off-body";
    tip.textContent = s.settings?.pause_on_not_worn
      ? (currentLang === "vi"
          ? "Đồng hồ ngồi đang tạm dừng để tránh báo nhầm khi bạn đặt thiết bị trên bàn."
          : "Your sitting timer is paused so leaving the sensor on a desk will not trigger false reminders.")
      : (currentLang === "vi"
          ? "Bạn đang tắt tính năng tạm dừng khi tháo thiết bị trong Cài đặt cá nhân."
          : "Pause-when-off-body is turned off in Personal Preferences.");
    return;
  }
  if (lvl >= 2) {
    const goalTxt = formatRecoveryTargetLabel(s.recovery_target_sec || 90, s.recovery_target_steps || 0);
    head.textContent = currentLang === "vi" ? "Đã đến lúc đứng dậy hồi phục" : "Time to stand up and recover";
    tip.textContent = currentLang === "vi"
      ? `Thực hiện ${goalTxt}. Còi sẽ tự tắt khi bạn đứng dậy và mở khóa khi đủ thời gian/bước.`
      : `Complete ${goalTxt}. Alarms mute as soon as you stand up.`;
    return;
  }
  if (act === "WALKING" || act === "STANDING") {
    head.textContent = currentLang === "vi" ? "Tư thế vận động rất tốt" : "Great active posture";
    tip.textContent = currentLang === "vi"
      ? "Đứng hoặc đi lại giúp giải phóng áp lực cho vùng thắt lưng và cải thiện tuần hoàn máu."
      : "Standing and walking relieve lower-back pressure and keep your circulation active.";
    return;
  }
  head.textContent = currentLang === "vi" ? "Bạn đang ngồi làm việc" : "Monitoring your sitting posture";
  tip.textContent = currentLang === "vi"
    ? "Giữ màn hình ngang tầm mắt, thả lỏng hai vai và đặt hai bàn chân chạm phẳng trên sàn."
    : "Keep your screen at eye level, shoulders relaxed, and both feet resting flat on the floor.";
}

function render(s) {
  latestState = s;
  const st = s.settings || {};
  setConnectionPill(s);

  const active = !!(s.connected || s.demo_mode);
  const act = s.activity || "UNKNOWN";
  const dict = POSTURE_LABELS[currentLang] || POSTURE_LABELS.vi;
  $("postureLabel").textContent = active ? (dict[act] || dict.UNKNOWN) : dict.OFFLINE;

  const badge = $("postureBadge");
  badge.className = "posture-badge";
  if (active) {
    if (act === "SITTING") badge.classList.add("state-sitting");
    else if (act === "STANDING") badge.classList.add("state-standing");
    else if (act === "WALKING") badge.classList.add("state-walking");
    else if (act === "NOT_WORN") badge.classList.add("state-notworn");
  }

  $("activeProfileChip").textContent = getProfileDisplayName(st.profile || "standard_office");

  // Sitting ring and thresholds
  const sitSec = s.sitting_seconds || 0;
  const l1 = st.lvl1_sec || 1800;
  const l2 = st.lvl2_sec || 2700;
  const l3 = st.lvl3_sec || 3600;
  const lvl = s.alert_level || 0;

  $("sittingTime").textContent = fmtTime(sitSec);
  const ratio = Math.min(1, Math.max(0, sitSec / Math.max(1, l3)));
  const ringFill = $("sittingRingFill");
  ringFill.style.strokeDashoffset = (RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2);
  ringFill.classList.toggle("warn", lvl === 1 || lvl === 2);
  ringFill.classList.toggle("danger", lvl >= 3);

  const barFill = $("sittingProgressBar");
  barFill.style.width = `${(ratio * 100).toFixed(1)}%`;
  barFill.classList.toggle("warn", lvl === 1 || lvl === 2);
  barFill.classList.toggle("danger", lvl >= 3);
  $("cyclePercentText").textContent = `${Math.round(ratio * 100)}%`;

  $("lblThresholdL1").textContent = fmtFriendlyDuration(l1);
  $("lblThresholdL2").textContent = fmtFriendlyDuration(l2);
  $("lblThresholdL3").textContent = fmtFriendlyDuration(l3);

  $("tickL1").classList.toggle("reached", sitSec >= l1);
  $("tickL2").classList.toggle("reached", sitSec >= l2);
  $("tickL3").classList.toggle("reached", sitSec >= l3);

  // Next break hint inside ring
  const hintEl = $("nextBreakHint");
  if (!active) {
    hintEl.textContent = currentLang === "vi" ? "Đang chờ kết nối thiết bị" : "Waiting for device";
  } else if (sitSec >= l3) {
    hintEl.textContent = currentLang === "vi" ? "Đã tới lúc đứng dậy nghỉ" : "Break overdue";
  } else if (sitSec < l1) {
    hintEl.textContent = currentLang === "vi"
      ? `Còn ${fmtFriendlyDuration(l1 - sitSec)} tới nhắc nhẹ`
      : `${fmtFriendlyDuration(l1 - sitSec)} to gentle nudge`;
  } else {
    hintEl.textContent = currentLang === "vi"
      ? `Còn ${fmtFriendlyDuration(l3 - sitSec)} tới giờ nghỉ`
      : `${fmtFriendlyDuration(l3 - sitSec)} to break`;
  }

  // Snooze pill & NOT_WORN note
  const snoozeSec = s.snooze_remaining_sec || 0;
  $("snoozeStatusPill").hidden = snoozeSec <= 0;
  if (snoozeSec > 0) {
    $("snoozeStatusText").textContent = currentLang === "vi"
      ? `Đang tạm hoãn nhắc: còn ${fmtTime(snoozeSec)}`
      : `Snoozed: ${fmtTime(snoozeSec)} remaining`;
  }

  const nwNote = $("notWornNote");
  if (act === "NOT_WORN" || (s.not_worn_seconds || 0) > 0) {
    nwNote.hidden = false;
    nwNote.textContent = st.pause_on_not_worn
      ? (currentLang === "vi"
          ? `Đã tạm dừng đếm giờ ngồi khi tháo thiết bị (${fmtFriendlyDuration(s.not_worn_seconds || 0)})`
          : `Paused while off-body (${fmtFriendlyDuration(s.not_worn_seconds || 0)})`)
      : (currentLang === "vi"
          ? `Đang tiếp tục đếm thời gian tháo thiết bị (${fmtFriendlyDuration(s.not_worn_seconds || 0)})`
          : `Off-body time counted (${fmtFriendlyDuration(s.not_worn_seconds || 0)})`);
  } else {
    nwNote.hidden = true;
  }

  // Recovery & Steps card
  const recSec = s.recovery_seconds || 0;
  const targetSec = s.recovery_target_sec || st.lvl1_break_sec || 60;
  const targetSteps = s.recovery_target_steps || 0;
  const stepsReset = s.steps_since_reset || 0;
  const recActive = !!s.recovery_active;
  const graceSec = s.recovery_grace_sec || 0;

  $("stepsSinceReset").textContent = `${recSec}s`;
  $("stepsTarget").textContent = `${targetSec}s`;
  $("stepsTotal").textContent = (s.steps_total || 0).toLocaleString();

  if (graceSec > 0) {
    $("stepsSub").textContent = currentLang === "vi"
      ? `Ngồi xuống lại! Đứng dậy trong ${graceSec}s để giữ tiến độ`
      : `Seated! Stand up within ${graceSec}s to keep progress`;
  } else if (recActive) {
    $("stepsSub").textContent = currentLang === "vi"
      ? `Đang hồi phục (đã tắt còi) · Đứng/đi đến ${targetSec}s`
      : `Recovering (alarms muted) · Keep moving to ${targetSec}s`;
  } else {
    $("stepsSub").textContent = currentLang === "vi"
      ? `Mục tiêu Mức ${lvl}: ${formatRecoveryTargetLabel(targetSec, targetSteps)}`
      : `Level ${lvl} goal: ${formatRecoveryTargetLabel(targetSec, targetSteps)}`;
  }

  const timeRatio = Math.min(1, recSec / Math.max(1, targetSec));
  const stepRatio = targetSteps > 0 ? Math.min(1, stepsReset / Math.max(1, targetSteps)) : 1;
  const combinedPct = targetSteps > 0 ? (50 * timeRatio + 50 * stepRatio) : (100 * timeRatio);
  $("stepsProgressFill").style.width = `${Math.min(100, combinedPct)}%`;

  if ($("recoveryStepsMeta")) {
    $("recoveryStepsMeta").hidden = targetSteps <= 0;
    if (targetSteps > 0 && $("recoveryStepsFraction")) {
      $("recoveryStepsFraction").textContent = currentLang === "vi"
        ? `${stepsReset} / ${targetSteps} bước`
        : `${stepsReset} / ${targetSteps} steps`;
    }
  }

  // Sync quick profile dropdown cleanly (hide showcase_demo unless currently active)
  const qSel = $("quickProfileSelect");
  if (qSel && st.profile) {
    let demoOpt = qSel.querySelector('option[value="showcase_demo"]');
    if (st.profile === "showcase_demo") {
      if (!demoOpt) {
        demoOpt = document.createElement("option");
        demoOpt.value = "showcase_demo";
        qSel.appendChild(demoOpt);
      }
      demoOpt.textContent = t("profShowcaseActive");
    } else if (demoOpt) {
      demoOpt.remove();
    }
    if (qSel.value !== st.profile) qSel.value = st.profile;
  }

  // Disciplined Snooze quota & recovery hint
  const snoozeLeft = s.snooze_remaining_count ?? 0;
  const snoozeMax = s.snooze_max ?? (st.max_snoozes ?? 2);
  const qSnooze = $("quickSnoozeBtn");
  if (qSnooze) {
    const canSnooze = lvl >= 1 && lvl < 3 && snoozeLeft > 0 && snoozeSec <= 0;
    qSnooze.disabled = !canSnooze;
    qSnooze.textContent = currentLang === "vi"
      ? `Hoãn nhắc (còn ${snoozeLeft}/${snoozeMax})`
      : `Snooze (${snoozeLeft}/${snoozeMax} left)`;
  }

  const lockHint = $("strictLockHint");
  if (lockHint) {
    lockHint.hidden = false;
    if (lvl >= 3) {
      lockHint.textContent = currentLang === "vi"
        ? `Mức 3 không thể hoãn hoặc bỏ qua. Đứng dậy ${formatRecoveryTargetLabel(targetSec, targetSteps)} để đặt lại (còi sẽ tự tắt khi đứng).`
        : `Level 3 cannot be snoozed or skipped. Complete ${formatRecoveryTargetLabel(targetSec, targetSteps)} to reset (alarms mute while standing).`;
    } else if (lvl === 0) {
      lockHint.textContent = currentLang === "vi"
        ? `Đứng/đi ${targetSec} giây bất kỳ lúc nào để nghỉ sớm · Hạn mức hoãn: ${snoozeMax} lần/chu kỳ.`
        : `Stand/move ${targetSec}s anytime for a break · Snooze quota: ${snoozeMax} per cycle.`;
    } else {
      lockHint.textContent = currentLang === "vi"
        ? `Hoàn thành ${formatRecoveryTargetLabel(targetSec, targetSteps)} để đặt lại đồng hồ (còi tắt khi bạn đứng lên).`
        : `Complete ${formatRecoveryTargetLabel(targetSec, targetSteps)} to reset timer (alarms mute while standing).`;
    }
  }

  updateGuidance(s);
  updateLockout(s);
  syncBrowserLevelNotifications(s);
}

/* ---------------- BROWSER SYSTEM NOTIFICATIONS ---------------- */
let lastBrowserAlertLevel = 0;

function ensureBrowserNotificationPermission() {
  if (!("Notification" in window)) return Promise.resolve("unsupported");
  if (Notification.permission === "granted") return Promise.resolve("granted");
  if (Notification.permission === "denied") return Promise.resolve("denied");
  return Notification.requestPermission().catch(() => "default");
}

function sendBrowserNotification(title, body, tag = "smartbreak-alert") {
  const enabled = latestState?.settings?.desktop_notifications_enabled !== false;
  if (!enabled) return false;
  if (!("Notification" in window) || Notification.permission !== "granted") return false;
  try {
    const n = new Notification(title, {
      body,
      icon: "/static/logo.png",
      tag,
      renotify: true,
    });
    n.onclick = () => {
      try { window.focus(); } catch (_) {}
      n.close();
    };
    return true;
  } catch (_) {
    return false;
  }
}

function syncBrowserLevelNotifications(s) {
  const lvl = Number(s.alert_level || 0);
  if (lvl > lastBrowserAlertLevel && lvl >= 1) {
    const dur = fmtFriendlyDuration(s.sitting_seconds || 0);
    const goalTxt = formatRecoveryTargetLabel(s.recovery_target_sec || 60, s.recovery_target_steps || 0);
    if (lvl === 1) {
      sendBrowserNotification(
        currentLang === "vi" ? "SmartBreak - Nhắc nghỉ nhẹ (Mức 1)" : "SmartBreak - Gentle Nudge (Level 1)",
        currentLang === "vi"
          ? `Bạn đã ngồi ${dur}. Hãy đứng dậy ${goalTxt} (tự tắt còi khi đứng lên)!`
          : `You have been sitting for ${dur}. Stand up for ${goalTxt}!`,
        "sb-alert-level"
      );
    } else if (lvl === 2) {
      sendBrowserNotification(
        currentLang === "vi" ? "SmartBreak - Cảnh báo ngồi lâu (Mức 2)" : "SmartBreak - Sitting Warning (Level 2)",
        currentLang === "vi"
          ? `Đã ngồi ${dur}! Cần ${goalTxt} để đặt lại đồng hồ.`
          : `Sitting reached ${dur}! Complete ${goalTxt} to reset.`,
        "sb-alert-level"
      );
    } else if (lvl >= 3) {
      sendBrowserNotification(
        currentLang === "vi" ? "SmartBreak - Bắt buộc hồi phục (Mức 3)" : "SmartBreak - Recovery Required (Level 3)",
        currentLang === "vi"
          ? `Đã ngồi ${dur}! Hãy đứng dậy hoàn thành ${goalTxt} để mở khóa.`
          : `Sitting reached ${dur}! Complete ${goalTxt} to unlock.`,
        "sb-alert-level"
      );
    }
  }
  lastBrowserAlertLevel = lvl;
}

/* ---------------- TODAY VIEW (FRIENDLY HISTORY) ---------------- */
function translateEvent(e) {
  const ev = String(e.event || "");
  const detail = String(e.detail || "");
  const actMapVi = {
    SITTING: "Ngồi làm việc",
    STANDING: "Đứng",
    WALKING: "Đi bộ",
    NOT_WORN: "Tháo thiết bị",
    UNKNOWN: "Chưa xác định",
  };
  const actMapEn = {
    SITTING: "Sitting",
    STANDING: "Standing",
    WALKING: "Walking",
    NOT_WORN: "Off-body",
    UNKNOWN: "Unknown",
  };
  const actLabel = (currentLang === "vi" ? actMapVi[detail] : actMapEn[detail]) || detail;

  if (ev === "break_confirmed" || ev === "break_confirmed_manual") {
    return {
      isHighlight: true,
      kind: "break",
      title: currentLang === "vi" ? "Hoàn thành một lần nghỉ ngơi" : "Completed a break",
      desc: detail === "demo_steps" || detail === "esp32_steps"
        ? (currentLang === "vi" ? "Đã đi đủ số bước mục tiêu" : "Walked the required target steps")
        : (currentLang === "vi" ? "Xác nhận đứng dậy nghỉ chủ động" : "Confirmed break manually"),
    };
  }
  if (ev === "snooze") {
    return {
      isHighlight: true,
      kind: "info",
      title: currentLang === "vi" ? "Hoãn nhắc nhở" : "Snoozed reminder",
      desc: currentLang === "vi" ? `Tạm hoãn thêm ${detail.replace("m", " phút")}` : `Delayed for ${detail.replace("m", " min")}`,
    };
  }
  if (ev === "manual_reset") {
    return {
      isHighlight: true,
      kind: "info",
      title: currentLang === "vi" ? "Đặt lại đồng hồ ngồi" : "Sitting timer reset",
      desc: currentLang === "vi" ? "Bắt đầu một chu kỳ mới" : "Started a fresh cycle",
    };
  }
  if (ev === "alert_level") {
    const lvlNum = Number(detail);
    if (lvlNum >= 1) {
      return {
        isHighlight: true,
        kind: lvlNum >= 3 ? "danger" : "alert",
        title: currentLang === "vi" ? `Nhắc nhở nghỉ ngơi Mức ${lvlNum}` : `Break Reminder Level ${lvlNum}`,
        desc: currentLang === "vi"
          ? `Thời gian ngồi đã đạt ${fmtFriendlyDuration(e.sitting_seconds)}`
          : `Continuous sitting reached ${fmtFriendlyDuration(e.sitting_seconds)}`,
      };
    }
    return {
      isHighlight: false,
      kind: "break",
      title: currentLang === "vi" ? "Trở lại trạng thái bình thường" : "Returned to normal state",
      desc: currentLang === "vi" ? "Cảnh báo đã được xóa" : "Reminder cleared",
    };
  }
  if (ev === "activity_change") {
    return {
      isHighlight: false,
      kind: "info",
      title: currentLang === "vi" ? `Chuyển sang: ${actLabel}` : `Switched to: ${actLabel}`,
      desc: currentLang === "vi" ? `Tổng bước trong ngày: ${e.steps_total || 0}` : `Total steps today: ${e.steps_total || 0}`,
    };
  }
  if (ev === "settings_updated") {
    return {
      isHighlight: false,
      kind: "info",
      title: currentLang === "vi" ? "Đã cập nhật cài đặt nhắc nghỉ" : "Updated break preferences",
      desc: "",
    };
  }
  if (ev === "device_disconnected") {
    return {
      isHighlight: false,
      kind: "alert",
      title: currentLang === "vi" ? "Thiết bị tạm ngắt kết nối" : "Sensor temporarily disconnected",
      desc: "",
    };
  }
  if (ev === "server_start" || ev === "server_stop") {
    return {
      isHighlight: false,
      kind: "info",
      title: ev === "server_start"
        ? (currentLang === "vi" ? "Hệ thống bắt đầu phiên theo dõi" : "Monitoring session started")
        : (currentLang === "vi" ? "Hệ thống kết thúc phiên theo dõi" : "Monitoring session ended"),
      desc: "",
    };
  }
  if (ev === "demo_start" || ev === "demo_stop") {
    return {
      isHighlight: false,
      kind: "info",
      title: ev === "demo_start"
        ? (currentLang === "vi" ? "Bắt đầu chế độ mô phỏng" : "Simulation started")
        : (currentLang === "vi" ? "Kết thúc chế độ mô phỏng" : "Simulation ended"),
      desc: "",
    };
  }
  return null;
}

function renderTimeline() {
  const listEl = $("timelineList");
  const boxEl = $("historyStateBox");
  const titleEl = $("historyStateTitle");
  const descEl = $("historyStateDesc");
  const retryEl = $("historyRetryBtn");

  const translated = cachedHistoryEvents
    .map((e) => ({ raw: e, info: translateEvent(e) }))
    .filter((item) => item.info !== null);

  const visible = timelineFilter === "highlights"
    ? translated.filter((item) => item.info.isHighlight)
    : translated;

  if (cachedHistoryEvents.length === 0) {
    listEl.innerHTML = "";
    boxEl.className = "state-box";
    boxEl.hidden = false;
    retryEl.hidden = true;
    titleEl.textContent = currentLang === "vi" ? "Chưa có hoạt động nào hôm nay" : "No activity recorded yet today";
    descEl.textContent = currentLang === "vi"
      ? "Hãy đeo thiết bị khi ngồi làm việc để SmartBreak bắt đầu ghi nhận tư thế và các lần nghỉ của bạn."
      : "Wear your sensor while working at your desk so SmartBreak can track posture balance and breaks.";
    return;
  }

  if (visible.length === 0) {
    listEl.innerHTML = "";
    boxEl.className = "state-box";
    boxEl.hidden = false;
    retryEl.hidden = true;
    titleEl.textContent = currentLang === "vi"
      ? "Chưa có lần nghỉ hoặc nhắc nhở nào"
      : "No breaks or alerts recorded yet";
    descEl.textContent = currentLang === "vi"
      ? "Chọn bộ lọc 'Tất cả' bên trên để xem toàn bộ lịch sử thay đổi tư thế."
      : "Switch to 'All activity' above to view all posture transitions.";
    return;
  }

  boxEl.hidden = true;
  listEl.innerHTML = visible.slice(0, 60).map(({ raw, info }) => `
    <li class="timeline-item">
      <div class="timeline-main">
        <span class="timeline-marker kind-${info.kind}" aria-hidden="true"></span>
        <div>
          <div class="timeline-title">${esc(info.title)}</div>
          ${info.desc ? `<div class="timeline-detail">${esc(info.desc)}</div>` : ""}
        </div>
      </div>
      <span class="timeline-time">${esc(fmtClockShort(raw.timestamp))}</span>
    </li>
  `).join("");
}

async function loadHistory() {
  const boxEl = $("historyStateBox");
  const titleEl = $("historyStateTitle");
  const descEl = $("historyStateDesc");
  const retryEl = $("historyRetryBtn");

  boxEl.className = "state-box";
  boxEl.hidden = false;
  retryEl.hidden = true;
  titleEl.textContent = currentLang === "vi" ? "Đang tải dữ liệu hôm nay..." : "Loading today's activity...";
  descEl.textContent = currentLang === "vi" ? "Vui lòng đợi trong giây lát." : "Please wait a moment.";

  try {
    const d = await apiJson("/api/history");
    const du = d.summary?.durations || {};
    const sit = Number(du.SITTING || 0);
    const stand = Number(du.STANDING || 0);
    const walk = Number(du.WALKING || 0);
    const nw = Number(du.NOT_WORN || 0);
    const total = sit + stand + walk + nw;

    $("hSitting").textContent = fmtFriendlyDuration(sit);
    $("hStanding").textContent = fmtFriendlyDuration(stand);
    $("hWalking").textContent = fmtFriendlyDuration(walk);
    $("hBreaks").textContent = `${d.summary?.breaks || 0}`;
    $("hBreaksMeta").textContent = currentLang === "vi"
      ? `${d.summary?.snoozes || 0} lần hoãn nhắc`
      : `${d.summary?.snoozes || 0} snoozes`;

    const compPct = d.summary?.compliance_pct;
    if ($("hCompliance")) {
      $("hCompliance").textContent = compPct != null ? `${compPct}%` : "--";
      const alertsToday = Number(d.summary?.alerts || 0);
      $("hComplianceMeta").textContent = alertsToday > 0
        ? (currentLang === "vi" ? `${d.summary?.breaks || 0}/${alertsToday} chu kỳ đạt` : `${d.summary?.breaks || 0}/${alertsToday} alerts met`)
        : (currentLang === "vi" ? "Chưa có chu kỳ nhắc" : "No alerts triggered yet");
    }

    const trendEl = $("weeklyTrendBars");
    if (trendEl) {
      const days = Array.isArray(d.daily_trend) ? d.daily_trend : [];
      const maxMin = Math.max(...days.map((x) => (x.sitting_min || 0) + (x.active_min || 0)), 10);
      trendEl.innerHTML = days.map((day) => {
        const sitMin = Number(day.sitting_min || 0);
        const actMin = Number(day.active_min || 0);
        const sitH = Math.min(100, (sitMin / maxMin) * 100);
        const actH = Math.min(100 - sitH, (actMin / maxMin) * 100);
        const tip = `${day.date}: ${sitMin}m sit, ${actMin}m active, ${day.breaks || 0} breaks`;
        return `<div class="weekly-day" title="${esc(tip)}">
          <div class="weekly-col-meta">${day.breaks ? `${day.breaks}✓` : ""}</div>
          <div class="weekly-col-track">
            <div class="weekly-seg-act" style="height:${actH.toFixed(1)}%"></div>
            <div class="weekly-seg-sit" style="height:${sitH.toFixed(1)}%"></div>
          </div>
          <div class="weekly-day-label">${esc(day.label || "")}</div>
        </div>`;
      }).join("");
    }

    if (total > 0) {
      $("segSitting").style.width = `${((sit / total) * 100).toFixed(1)}%`;
      $("segStanding").style.width = `${((stand / total) * 100).toFixed(1)}%`;
      $("segWalking").style.width = `${((walk / total) * 100).toFixed(1)}%`;
      $("segNotWorn").style.width = `${((nw / total) * 100).toFixed(1)}%`;

      const activeMin = Math.round((stand + walk) / 60);
      const sitPct = Math.round((sit / total) * 100);
      $("todayInsightText").textContent = currentLang === "vi"
        ? `Hôm nay bạn ngồi chiếm ${sitPct}% thời gian theo dõi và đã vận động (đứng/đi bộ) được ${activeMin} phút.`
        : `Sitting accounts for ${sitPct}% of tracked time today, with ${activeMin} minutes spent standing or walking.`;
    } else {
      $("segSitting").style.width = "0%";
      $("segStanding").style.width = "0%";
      $("segWalking").style.width = "0%";
      $("segNotWorn").style.width = "0%";
      $("todayInsightText").textContent = currentLang === "vi"
        ? "Chưa có dữ liệu cân bằng tư thế hôm nay."
        : "No posture balance data recorded yet today.";
    }

    cachedHistoryEvents = Array.isArray(d.events) ? d.events : [];
    renderTimeline();
  } catch (err) {
    $("timelineList").innerHTML = "";
    boxEl.className = "state-box error-box";
    boxEl.hidden = false;
    retryEl.hidden = false;
    titleEl.textContent = currentLang === "vi" ? "Không thể tải dữ liệu hôm nay" : "Unable to load today's history";
    descEl.textContent = currentLang === "vi"
      ? `Đã xảy ra lỗi kết nối (${err.message}). Hãy kiểm tra máy chủ và thử lại.`
      : `Connection error (${err.message}). Check the server and try again.`;
  }
}

$("refreshHistoryBtn").addEventListener("click", loadHistory);
$("exportReportBtn")?.addEventListener("click", () => {
  window.location.href = "/api/history/export";
});
$("historyRetryBtn").addEventListener("click", loadHistory);
$("filterHighlightsBtn").addEventListener("click", () => {
  timelineFilter = "highlights";
  $("filterHighlightsBtn").classList.add("active");
  $("filterAllBtn").classList.remove("active");
  renderTimeline();
});
$("filterAllBtn").addEventListener("click", () => {
  timelineFilter = "all";
  $("filterAllBtn").classList.add("active");
  $("filterHighlightsBtn").classList.remove("active");
  renderTimeline();
});

/* ---------------- PERSONAL PREFERENCES (MINUTE UNITS) ---------------- */
function syncPresetCardsSelection(profileName) {
  const userPresets = ["standard_office", "pomodoro", "strict_focus"];
  selectedPrefProfile = userPresets.includes(profileName) ? profileName : "custom";
  document.querySelectorAll(".preset-card").forEach((card) => {
    const radio = card.querySelector('input[type="radio"]');
    const isMatch = radio && radio.value === selectedPrefProfile;
    if (radio) radio.checked = isMatch;
    card.classList.toggle("selected", isMatch);
  });
}

function populateMinuteInputs(lvl1Sec, lvl2Sec, lvl3Sec) {
  const isSubMinute = lvl1Sec < 60 || lvl2Sec < 60 || lvl3Sec < 60;
  $("subMinuteNotice").hidden = !isSubMinute;
  if (isSubMinute) {
    const m1 = Math.max(1, Math.round(lvl1Sec / 60));
    const m2 = Math.max(m1 + 1, Math.round(lvl2Sec / 60));
    const m3 = Math.max(m2 + 1, Math.round(lvl3Sec / 60));
    $("prefLvl1Min").value = m1;
    $("prefLvl2Min").value = m2;
    $("prefLvl3Min").value = m3;
  } else {
    $("prefLvl1Min").value = Math.round(lvl1Sec / 60);
    $("prefLvl2Min").value = Math.round(lvl2Sec / 60);
    $("prefLvl3Min").value = Math.round(lvl3Sec / 60);
  }
}

async function loadPreferencesForm() {
  $("prefValidationError").hidden = true;
  try {
    const d = await apiJson("/api/settings");
    cachedProfiles = d.profiles;
    const st = d.settings;

    syncPresetCardsSelection(st.profile);
    populateMinuteInputs(st.lvl1_sec, st.lvl2_sec, st.lvl3_sec);
    $("prefSnoozeMin").value = st.snooze_minutes;
    $("prefSoundEnabled").checked = !!st.sound_enabled;
    $("prefForceSystemVolume").checked = st.force_system_volume !== false;
    if ($("prefDesktopNotifications")) {
      $("prefDesktopNotifications").checked = st.desktop_notifications_enabled !== false;
    }
    $("prefPauseNotWorn").checked = !!st.pause_on_not_worn;
  } catch (err) {
    toast(err.message);
  }
}

document.querySelectorAll('input[name="workPreset"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    const p = radio.value;
    syncPresetCardsSelection(p);
    if (cachedProfiles && cachedProfiles[p]) {
      const prof = cachedProfiles[p];
      populateMinuteInputs(prof.lvl1_sec, prof.lvl2_sec, prof.lvl3_sec);
      $("prefSnoozeMin").value = prof.snooze_minutes;
      $("prefSoundEnabled").checked = !!prof.sound_enabled;
      $("prefPauseNotWorn").checked = !!prof.pause_on_not_worn;
    }
    $("prefValidationError").hidden = true;
  });
});

["prefLvl1Min", "prefLvl2Min", "prefLvl3Min", "prefSnoozeMin"].forEach((id) => {
  $(id).addEventListener("input", () => {
    syncPresetCardsSelection("custom");
    $("prefValidationError").hidden = true;
  });
});

$("preferencesForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = $("prefValidationError");
  errEl.hidden = true;

  const l1 = Number($("prefLvl1Min").value);
  const l2 = Number($("prefLvl2Min").value);
  const l3 = Number($("prefLvl3Min").value);
  const snooze = Number($("prefSnoozeMin").value);

  if (!Number.isInteger(l1) || !Number.isInteger(l2) || !Number.isInteger(l3) || l1 < 1 || l1 >= l2 || l2 >= l3 || l3 > 240) {
    errEl.hidden = false;
    errEl.textContent = currentLang === "vi"
      ? "Các mốc thời gian phải là số nguyên (1 đến 240 phút) và tăng dần: Nhắc nhẹ < Nhắc vừa < Nghỉ vận động."
      : "Thresholds must be whole minutes (1 to 240) in ascending order: Gentle < Warning < Break due.";
    $("prefLvl1Min").focus();
    return;
  }
  if (!Number.isInteger(snooze) || snooze < 1 || snooze > 15) {
    errEl.hidden = false;
    errEl.textContent = currentLang === "vi"
      ? "Thời gian hoãn nhắc phải từ 1 đến 15 phút."
      : "Snooze duration must be between 1 and 15 minutes.";
    $("prefSnoozeMin").focus();
    return;
  }

  try {
    const payload = {
      profile: selectedPrefProfile || "custom",
      lvl1_sec: l1 * 60,
      lvl2_sec: l2 * 60,
      lvl3_sec: l3 * 60,
      snooze_minutes: snooze,
      sound_enabled: $("prefSoundEnabled").checked,
      force_system_volume: $("prefForceSystemVolume").checked,
      desktop_notifications_enabled: $("prefDesktopNotifications") ? $("prefDesktopNotifications").checked : true,
      pause_on_not_worn: $("prefPauseNotWorn").checked,
    };
    if (payload.desktop_notifications_enabled) {
      ensureBrowserNotificationPermission();
    }
    await post("/api/settings", payload);
    $("subMinuteNotice").hidden = true;
    toast(currentLang === "vi" ? "Đã lưu cài đặt cá nhân." : "Personal preferences saved.");
  } catch (err) {
    errEl.hidden = false;
    errEl.textContent = err.message;
  }
});

$("testNotifyBtn")?.addEventListener("click", async () => {
  const perm = await ensureBrowserNotificationPermission();
  try {
    const res = await post("/api/notify/test", { lang: currentLang });
    if (perm === "granted") {
      sendBrowserNotification(
        currentLang === "vi" ? "SmartBreak V3 - Thông báo trình duyệt" : "SmartBreak V3 - Browser Notification",
        currentLang === "vi"
          ? "Thông báo góc màn hình đã sẵn sàng hoạt động!"
          : "Corner notifications are active and ready!",
        "sb-test-notify"
      );
    }
    toast(
      res.desktop_sent
        ? (currentLang === "vi" ? "Đã gửi thông báo góc màn hình Windows!" : "Sent Windows corner toast notification!")
        : (currentLang === "vi" ? "Đã gửi thử thông báo trình duyệt." : "Sent browser test notification.")
    );
  } catch (err) {
    toast(err.message);
  }
});

$("testSoundBtn").addEventListener("click", async () => {
  try {
    const res = await post("/api/audio/test");
    if (!res.server_audio_played) {
      playSirenPulse(true);
    }
    toast(currentLang === "vi"
      ? "Đã tự bật loa 100% để phát thử còi và sẽ trả lại âm lượng cũ."
      : "Unmuted to 100% for alarm test and restoring previous volume.");
  } catch (e) {
    playSirenPulse(true);
    toast(currentLang === "vi" ? "Đang phát thử còi báo động công suất tối đa." : "Testing maximum-volume alarm siren.");
  }
});

$("restoreOfficeBtn").addEventListener("click", async () => {
  try {
    await post("/api/settings", { profile: "standard_office" });
    await loadPreferencesForm();
    toast(currentLang === "vi" ? "Đã khôi phục chế độ Văn phòng chuẩn." : "Restored Standard Office defaults.");
  } catch (err) {
    toast(err.message);
  }
});

/* ---------------- QUICK ACTIONS: PROFILE & DISCIPLINED SNOOZE ---------------- */
$("quickProfileSelect").addEventListener("change", async () => {
  const profile = $("quickProfileSelect").value;
  try {
    await post("/api/settings", { profile });
    toast(currentLang === "vi"
      ? `Đã chuyển sang: ${getProfileDisplayName(profile)}`
      : `Switched to: ${getProfileDisplayName(profile)}`);
  } catch (err) {
    toast(err.message);
  }
});

async function doSnooze() {
  try {
    const r = await post("/api/snooze");
    dismissedAlertCycle = false;
    const left = r.snooze_remaining_count ?? 0;
    const maxC = r.snooze_max ?? 0;
    toast(currentLang === "vi"
      ? `Đã hoãn nhắc thêm ${Math.round((r.snooze_seconds || 300) / 60)} phút (còn ${left}/${maxC} lượt).`
      : `Snoozed for ${Math.round((r.snooze_seconds || 300) / 60)} min (${left}/${maxC} left).`);
  } catch (e) {
    toast(e.message);
  }
}

$("quickSnoozeBtn")?.addEventListener("click", doSnooze);
$("bannerSnoozeBtn")?.addEventListener("click", doSnooze);

/* ---------------- FULLSCREEN & SOUND MUTE ---------------- */
$("lockoutFullscreenBtn").addEventListener("click", () => {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
});

$("lockoutMuteBtn").addEventListener("click", async () => {
  const lvl = latestState?.alert_level || 0;
  const recActive = !!(latestState?.recovery_active || latestState?.activity === "STANDING" || latestState?.activity === "WALKING");
  if (lvl >= 3 && !recActive) {
    toast(currentLang === "vi"
      ? "Không thể tắt còi khi đang ngồi ở Mức 3 — hãy đứng dậy vận động!"
      : "Cannot mute while seated at Level 3 — stand up to auto-mute!");
    return;
  }
  const st = latestState?.settings || {};
  const ctx = getAudioContext();
  if (ctx && ctx.state !== "running") {
    sirenMuted = false;
  } else {
    sirenMuted = !sirenMuted;
  }
  if (sirenMuted && st.force_system_volume && st.server_audio_available) {
    try {
      await post("/api/audio/silence");
    } catch (e) {
      sirenMuted = false;
      toast(e.message);
    }
  }
  updateMuteButtonText();
  if (sirenMuted) {
    stopAlertAudio();
  } else if (isLockoutActive && !latestState?.recovery_active && !(st.force_system_volume && st.server_audio_available)) {
    startAlertAudio(st.enforcement || "gentle_modal", true);
  }
});

/* ---------------- WEBSOCKET & BOOTSTRAP ---------------- */
function connectWs() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    serverOnline = true;
  };
  ws.onmessage = (ev) => {
    serverOnline = true;
    const s = JSON.parse(ev.data);
    render(s);
  };
  ws.onclose = () => {
    serverOnline = false;
    setConnectionPill(null);
    setTimeout(connectWs, 2000);
  };
  ws.onerror = () => ws.close();
}

if ($("clock")) $("clock").textContent = new Date().toLocaleTimeString();
setInterval(() => {
  if ($("clock")) $("clock").textContent = new Date().toLocaleTimeString();
}, 500);

/* ---------------- USER ACCOUNT SESSION & PROFILE ---------------- */
function getInitials(name) {
  const parts = String(name || "U").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function setInlineFeedback(elId, message, isError) {
  const el = $(elId);
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.classList.remove("is-error", "is-success");
    return;
  }
  el.textContent = message;
  el.classList.toggle("is-error", Boolean(isError));
  el.classList.toggle("is-success", !isError);
  el.hidden = false;
}

function renderAccountUI(user) {
  activeAccountUser = user || null;
  const menuWrap = $("accountMenuWrap");
  const guestLink = $("guestSignInLink");
  const signedInBlock = $("accountSignedInBlock");
  const guestBlock = $("accountGuestBlock");

  if (activeAccountUser) {
    const initials = getInitials(activeAccountUser.display_name || activeAccountUser.username);
    if (menuWrap) menuWrap.hidden = false;
    if (guestLink) guestLink.hidden = true;
    if ($("topbarAvatar")) $("topbarAvatar").textContent = initials;
    if ($("topbarUserName")) $("topbarUserName").textContent = activeAccountUser.display_name || activeAccountUser.username;
    if ($("dropdownDisplayName")) $("dropdownDisplayName").textContent = activeAccountUser.display_name || activeAccountUser.username;
    if ($("dropdownUsername")) $("dropdownUsername").textContent = `@${activeAccountUser.username}`;

    if (signedInBlock) signedInBlock.hidden = false;
    if (guestBlock) guestBlock.hidden = true;
    if ($("profileAvatarLg")) $("profileAvatarLg").textContent = initials;
    if ($("accountSectionTitle")) $("accountSectionTitle").textContent = activeAccountUser.display_name || activeAccountUser.username;
    if ($("accountSummaryMeta")) {
      const emailPart = activeAccountUser.email ? ` · ${activeAccountUser.email}` : "";
      $("accountSummaryMeta").textContent = `@${activeAccountUser.username}${emailPart}`;
    }
    if ($("acctDisplayName")) $("acctDisplayName").value = activeAccountUser.display_name || "";
    if ($("acctEmail")) $("acctEmail").value = activeAccountUser.email || "";
  } else {
    if (menuWrap) menuWrap.hidden = true;
    if (guestLink) guestLink.hidden = false;
    if (signedInBlock) signedInBlock.hidden = true;
    if (guestBlock) guestBlock.hidden = false;
  }

  const viewTuple = I18N[currentLang].views[currentView] || I18N[currentLang].views.workspace;
  if ($("viewSubtitle")) {
    $("viewSubtitle").textContent = formatViewSubtitle(currentView, viewTuple[1]);
  }
}

async function loadAccountSession() {
  try {
    const d = await apiJson("/api/auth/me");
    renderAccountUI(d && d.authenticated ? d.user : null);
  } catch (_) {
    renderAccountUI(null);
  }
}

function closeAccountMenu(restoreFocus = false) {
  const btn = $("accountMenuBtn");
  const dd = $("accountDropdown");
  if (!btn || !dd) return;
  dd.hidden = true;
  btn.setAttribute("aria-expanded", "false");
  if (restoreFocus) btn.focus();
}

$("accountMenuBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
  const dd = $("accountDropdown");
  const btn = $("accountMenuBtn");
  const willOpen = dd.hidden;
  dd.hidden = !willOpen;
  btn.setAttribute("aria-expanded", String(willOpen));
});

document.addEventListener("click", (e) => {
  const wrap = $("accountMenuWrap");
  if (wrap && !$("accountDropdown")?.hidden && !wrap.contains(e.target)) {
    closeAccountMenu(false);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("accountDropdown") && !$("accountDropdown").hidden) {
    closeAccountMenu(true);
  }
});

$("menuGoAccountBtn")?.addEventListener("click", () => {
  closeAccountMenu(false);
  location.hash = "preferences";
  setTimeout(() => {
    $("accountSectionCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
    $("acctDisplayName")?.focus();
  }, 60);
});

async function performUserLogout() {
  try {
    await post("/api/auth/logout");
  } catch (_) {}
  window.location.href = "/login";
}

$("menuLogoutBtn")?.addEventListener("click", performUserLogout);
$("cardLogoutBtn")?.addEventListener("click", performUserLogout);

const USER_EYE_OPEN = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const USER_EYE_OFF = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

document.querySelectorAll("[data-user-pw]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const inp = $(btn.getAttribute("data-user-pw"));
    if (!inp) return;
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    btn.setAttribute("aria-pressed", String(show));
    btn.innerHTML = show ? USER_EYE_OFF : USER_EYE_OPEN;
  });
});

$("profileUpdateForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  setInlineFeedback("profileFeedback", "", false);
  const btn = $("saveProfileBtn");
  btn.disabled = true;
  try {
    const res = await apiJson("/api/auth/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        display_name: $("acctDisplayName").value.trim(),
        email: $("acctEmail").value.trim(),
      }),
    });
    renderAccountUI(res.user);
    setInlineFeedback(
      "profileFeedback",
      currentLang === "vi" ? "Đã cập nhật hồ sơ cá nhân." : "Profile updated.",
      false
    );
    toast(currentLang === "vi" ? "Đã lưu thông tin tài khoản." : "Account profile saved.");
  } catch (err) {
    setInlineFeedback("profileFeedback", err.message, true);
  } finally {
    btn.disabled = false;
  }
});

$("userChangePwForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  setInlineFeedback("changePwFeedback", "", false);
  const btn = $("changePwSubmitBtn");
  btn.disabled = true;
  try {
    await post("/api/auth/change-password", {
      current_password: $("acctCurrentPw").value,
      new_password: $("acctNewPw").value,
      confirm_password: $("acctConfirmPw").value,
    });
    $("acctCurrentPw").value = "";
    $("acctNewPw").value = "";
    $("acctConfirmPw").value = "";
    setInlineFeedback(
      "changePwFeedback",
      currentLang === "vi" ? "Đổi mật khẩu thành công." : "Password updated successfully.",
      false
    );
    toast(currentLang === "vi" ? "Đã đổi mật khẩu tài khoản." : "Account password updated.");
  } catch (err) {
    setInlineFeedback("changePwFeedback", err.message, true);
  } finally {
    btn.disabled = false;
  }
});

document.querySelectorAll(".admin-entry-link").forEach((link) => {
  link.addEventListener("click", async (e) => {
    e.preventDefault();
    const targetHref = link.getAttribute("href") || "/admin";
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } catch (_) {}
    window.location.href = targetHref;
  });
});

applyTheme(currentTheme);
applyLanguage(currentLang);
showView(location.hash.slice(1) || "workspace");
loadAccountSession();
connectWs();
apiJson("/api/state")
  .then((s) => {
    serverOnline = true;
    render(s);
  })
  .catch(() => {
    serverOnline = false;
    setConnectionPill(null);
  });
