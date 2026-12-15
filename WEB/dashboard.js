"use strict";

const $ = (id) => document.getElementById(id);
const MAX_POINTS = 250; // 10 s at 25 Hz
const accHistory = [];
const gyroHistory = [];

let ws = null;
let toastTimer = null;
let currentView = "overview";
let historyTimer = null;
let chartDirty = false;
let serverOnline = false;
let latestState = null;
let dismissedAlertCycle = false;
let defaultPwdDismissed = false;

let currentLang = localStorage.getItem("sb_lang") === "vi" ? "vi" : "en";
let currentTheme = localStorage.getItem("sb_theme") === "light" ? "light" : "dark";

const COLORS = {
  STANDING: "var(--status-standing)",
  SITTING: "var(--status-sitting)",
  WALKING: "var(--status-walking)",
  NOT_WORN: "var(--status-notworn)",
  UNKNOWN: "var(--status-unknown)",
  OTHER_MOVEMENT: "var(--status-unknown)",
};

/* ---------------- i18n DICTIONARY (EN / VI) ---------------- */
const I18N = {
  en: {
    skipToMain: "Skip to main content",
    brandSub: "Posture & Active Break",
    navGroup: "WORKSPACE",
    navOverview: "Overview",
    navAnalytics: "Motion Analytics",
    navHistory: "Break History",
    navDataset: "Dataset & ML Lab",
    navSettings: "Settings & Policy",
    deviceTelemetry: "DEVICE TELEMETRY",
    waitingDevice: "Waiting for device",
    mobOverview: "Home",
    mobAnalytics: "Motion",
    mobHistory: "History",
    mobDataset: "ML Lab",
    mobSettings: "Settings",
    openMlLab: "Open ML Lab",
    startDemoBtn: "Start Demo Simulator",
    stopDemoBtn: "Stop Demo",
    applyShowcaseBtn: "10/15/20s Preset",
    tiltGaugeLabel: "Live Thigh-Tilt",
    snoozeAction: "Snooze",
    resetTimerBtn: "Reset Timer (Admin)",
    demoTitle: "Showcase & Simulator Studio",
    demoDescInactive: "Test the real 51-feature ML pipeline and break policies without physical ESP32 hardware.",
    demoDescActive: "Simulator streaming 50 Hz synthetic IMU waveforms through real feature extraction and Random Forest.",
    demoPostureLabel: "Posture:",
    demoTimeLabel: "Time & Steps:",
    demoAddStep: "+1 Step",
    cardPosture: "CURRENT POSTURE",
    cardSitting: "CONTINUOUS SITTING",
    cardSteps: "STEPS TODAY",
    cardAlert: "ALERT STATUS",
    chartMotionTitle: "Live motion intensity: acceleration magnitude (last 10 s)",
    chartAccLegend: "Acceleration magnitude (m/s²)",
    coachingTitle: "Break coaching & actions",
    coachingSub: "Ergonomic guidance and quick break controls",
    quickProfileLabel: "Active Alert Profile",
    accChartTitle: "Acceleration magnitude over last 10 s",
    gyroChartTitle: "Gyroscope rotational speed over last 10 s",
    classifierTitle: "Classifier output",
    classifierSub: "Latest 2-second sliding window",
    anStable: "Stable activity (effective)",
    anInfMode: "Inference source",
    anPitchRoll: "Pitch / Roll",
    anTilt: "Tilt vs. standing reference",
    anStepsLap: "Steps detected (server)",
    anStepsReset: "Recovery progress",
    adminLogoutBtn: "Sign out",
    anNote: "Sitting typically tilts 30-100 degrees from the calibrated standing vector. Steps are held until posture transitions out of SITTING/NOT_WORN.",
    histSitting: "SITTING TODAY",
    histStanding: "STANDING TODAY",
    histWalking: "WALKING TODAY",
    histNotWorn: "NOT WORN TODAY",
    histBreaks: "BREAKS TODAY",
    histSub: "From event log",
    eventLogTitle: "Activity & alert event log",
    refreshBtn: "Refresh",
    exportCsvBtn: "Export CSV",
    rawReportSummary: "Raw training log",
    cmTitle: "4×4 Confusion Matrix",
    fiTitle: "Top-8 Feature Importance",
    signalProofTitle: "DSP & Anti-Cheat Guard",
    defaultPwdWarn: "Security notice: Admin portal is still using the default password (admin123). Change it in Settings before public showcase.",
    changePwdNowBtn: "Change Password",
    soundLockedStand: "Stand up to auto-mute",
    colTime: "Time",
    colEvent: "Event",
    colDetail: "Detail",
    colActivity: "Activity",
    colSitting: "Sitting",
    colSteps: "Steps",
    colAlert: "Alert",
    mlCollectTitle: "Sensor calibration & data collection",
    mlCollectSub: "Record labelled IMU sessions on physical ESP32 hardware",
    demoIsolationNotice: "Demo Simulator is active. Dataset recording and calibration are locked to prevent polluting real training data.",
    calibrateBtn: "Calibrate standing reference (stand still 2 s)",
    lblStanding: "Stand still naturally",
    lblSitting: "Sit in normal posture",
    lblWalking: "Walk at varied pace",
    lblNotWorn: "Off-body / on desk",
    stopCollectBtn: "Stop data collection",
    collectNote: "3 required classes (STANDING, SITTING, WALKING) + optional NOT_WORN. Windows are 2 s with 1 s hop; the first window saves 2 s after starting.",
    mlModelTitle: "ML model & ESP32 hardware",
    mlModelSub: "RandomForest recognition and device telemetry",
    trainingWindows: "Training windows",
    trainBtn: "Train / Update ML Model",
    hwCalibration: "Calibration",
    hwEspControlled: "ESP32 controlled",
    dsSessionsTitle: "Recording sessions",
    colSession: "Session",
    colLabel: "Label",
    colWindows: "Windows",
    colStarted: "Started",
    clearDsBtn: "Clear dataset (backup kept)",
    trainReportTitle: "Training report",
    trainReportSub: "Session-grouped StratifiedGroupKFold evaluation",
    trainShortBtn: "Train",
    setPolicyTitle: "Alert policy & thresholds",
    setPolicySub: "Persisted in DATA/settings.json across server restarts",
    setProfileLabel: "Policy Profile",
    setLvl1Label: "Level 1 (sec)",
    setLvl2Label: "Level 2 (sec)",
    setLvl3Label: "Level 3 (sec)",
    setEnforcementLabel: "Level 3 Enforcement",
    setMaxSnoozesLabel: "Max Snoozes / Cycle",
    setSnoozeLabel: "Snooze Duration (1–15 min)",
    setLvl1BreakLabel: "Level 1 Stand/Move (sec)",
    setLvl2BreakLabel: "Level 2 Move Duration (sec)",
    setLvl2StepsLabel: "Level 2 Required Steps",
    setLvl3BreakLabel: "Level 3 Recovery Duration (sec)",
    setLvl3StepsLabel: "Level 3 Required Steps",
    setPauseNotWornLabel: "Pause sitting timer when NOT_WORN (prevents false alerts on desk)",
    setSoundLabel: "Enable Web Audio break chimes / alert tones",
    setHwSyncLabel: "Sync server policy alerts to ESP32 buzzer & alert LED",
    setRuleFallbackLabel: "Use rule-based tilt fallback if no ML model is trained yet",
    saveSettingsBtn: "Save Policy Settings",
    testAudioAlarmBtn: "Test Alarm (100% Laptop Volume)",
    setTransportTitle: "Hardware transport & security",
    setTransportSub: "Hot-switch connection without restarting the server",
    txKindLabel: "Telemetry Source",
    txSerialLabel: "Serial COM Port",
    scanPortsBtn: "Scan",
    txUdpLabel: "UDP Listen Port",
    applyTxBtn: "Apply Transport",
    adminSecTitle: "Optional Reset PIN Protection",
    adminSecDesc: "Disabled by default. When enabled, manual timer resets verify your PIN on the server.",
    setAdminPinEnableLabel: "Require server-verified Admin PIN for manual Reset",
    setAdminPinLabel: "New Admin PIN (4-16 chars, leave blank to keep existing)",
    saveSecurityBtn: "Update PIN Settings",
    footerMeta: "Local IMU inference · Serial / UDP / Demo Simulator · Policy Engine",
    fullscreenBtn: "Fullscreen",
    cancelBtn: "Cancel",
    adminModalTitle: "Admin PIN Verification",
    adminModalDesc: "Enter your configured Admin PIN to reset the sitting timer.",
    adminPinLabel: "Admin PIN",
    unlockBtn: "Verify & Reset",
    views: {
      overview: ["POSTURE / OVERVIEW", "Posture & Break Monitor", "Real-time posture tracking, ergonomic break reminders, and recovery progress"],
      analytics: ["TELEMETRY / MOTION", "Motion & Classifier Analytics", "Live IMU waveforms, class probabilities, and step validation"],
      history: ["ACTIVITY / HISTORY", "Daily Posture & Break History", "Time spent per posture, break completions, and system events"],
      dataset: ["ML WORKBENCH / LAB", "Dataset & Model Lab", "Sensor calibration, labelled data collection, and Random Forest training"],
      settings: ["POLICY / CONFIGURATION", "Settings, Profiles & Transport", "Configure alert profiles, tiered recovery targets, COM/UDP transport, and PIN lock"],
    },
    chartEmpty: "Waiting for sensor samples... Connect ESP32 or start Demo Simulator.",
    notWornPaused: "Off-body policy: sitting timer paused while NOT_WORN.",
    notWornCounting: "Off-body policy: counting NOT_WORN toward sitting time.",
    modelDefaultInfo: "Collect 3 required classes (STANDING, SITTING, WALKING) + optional NOT_WORN (>= 2 sessions each) before training.",
    loadingHistory: "Loading activity history...",
    emptyHistory: "No logged events yet. Start Demo Simulator or connect ESP32 to record posture events.",
    loadingDataset: "Loading dataset sessions...",
    emptyDataset: "No recording sessions yet. Calibrate on physical hardware and record sessions above.",
    deleteBtn: "Delete",
    confirmDeleteSession: (id) => `Delete session #${id}?`,
    confirmClearDataset: "Clear the entire dataset? A backup CSV is kept in DATA/.",
    themeDark: "Theme: Dark",
    themeLight: "Theme: Light",
    soundOn: "Sound: ON",
    soundOff: "Sound: OFF",
    soundBlocked: "Sound: Click to Enable",
    profStandardOffice: "Standard Office (30 / 45 / 60 min)",
    profPomodoro: "Pomodoro Ergonomic (20 / 25 / 30 min)",
    profStrictFocus: "Strict Focus Lockdown (25 / 35 / 45 min)",
    profShowcaseDemo: "Showcase / Bench Demo (10 / 15 / 20 s)",
    profCustom: "Custom Policy",
    enfGentleModal: "Gentle Break Modal (Recommended)",
    enfLockdown: "Strict Focus Lockdown",
    enfPassiveBanner: "Passive Top Banner Only",
    txSerialOpt: "USB Serial (115200 baud)",
    txUdpOpt: "Wi-Fi UDP",
    txDemoOpt: "Showcase Demo Simulator",
    txPortPlaceholder: "-- Select detected port --",
  },
  vi: {
    skipToMain: "Chuyển tới nội dung chính",
    brandSub: "Giám sát Tư thế & Nghỉ ngơi",
    navGroup: "KHÔNG GIAN LÀM VIỆC",
    navOverview: "Tổng quan",
    navAnalytics: "Phân tích Chuyển động",
    navHistory: "Lịch sử Nghỉ ngơi",
    navDataset: "Dữ liệu & Mô hình ML",
    navSettings: "Cài đặt & Chính sách",
    deviceTelemetry: "TRẠNG THÁI THIẾT BỊ",
    waitingDevice: "Đang chờ thiết bị",
    mobOverview: "Tổng quan",
    mobAnalytics: "Tín hiệu",
    mobHistory: "Lịch sử",
    mobDataset: "ML Lab",
    mobSettings: "Cài đặt",
    openMlLab: "Mở ML Lab",
    startDemoBtn: "Bật Mô phỏng Demo",
    stopDemoBtn: "Tắt Demo",
    applyShowcaseBtn: "Mốc Demo 10/15/20s",
    tiltGaugeLabel: "Góc nghiêng đùi trực tiếp",
    snoozeAction: "Hoãn nhắc",
    resetTimerBtn: "Đặt lại (Quản trị)",
    demoTitle: "Bảng Trình diễn & Giả lập Cảm biến",
    demoDescInactive: "Thử nghiệm luồng ML 51 đặc trưng và chính sách cảnh báo mà không cần ESP32 vật lý.",
    demoDescActive: "Bộ giả lập đang phát tín hiệu IMU 50 Hz qua bộ trích xuất đặc trưng và Random Forest thật.",
    demoPostureLabel: "Tư thế:",
    demoTimeLabel: "Thời gian & Bước:",
    demoAddStep: "+1 Bước",
    cardPosture: "TƯ THẾ HIỆN TẠI",
    cardSitting: "THỜI GIAN NGỒI LIÊN TỤC",
    cardSteps: "SỐ BƯỚC HÔM NAY",
    cardAlert: "MỨC CẢNH BÁO",
    chartMotionTitle: "Cường độ chuyển động trực tiếp: độ lớn gia tốc (10 giây gần nhất)",
    chartAccLegend: "Độ lớn gia tốc (m/s²)",
    coachingTitle: "Hướng dẫn nghỉ ngơi & Thao tác",
    coachingSub: "Gợi ý công thái học và điều khiển nhanh",
    quickProfileLabel: "Hồ sơ Cảnh báo Đang dùng",
    accChartTitle: "Độ lớn gia tốc trong 10 giây gần nhất",
    gyroChartTitle: "Tốc độ góc con quay hồi chuyển (10 giây gần nhất)",
    classifierTitle: "Đầu ra bộ phân loại",
    classifierSub: "Cửa sổ trượt 2 giây mới nhất",
    anStable: "Trạng thái ổn định (hiệu lực)",
    anInfMode: "Nguồn suy luận",
    anPitchRoll: "Góc Pitch / Roll",
    anTilt: "Độ nghiêng so với mốc đứng",
    anStepsLap: "Số bước phát hiện (server)",
    anStepsReset: "Tiến trình hồi phục",
    adminLogoutBtn: "Đăng xuất",
    anNote: "Khi ngồi, cảm biến thường nghiêng 30-100 độ so với trục đứng chuẩn. Bước chân được giữ lại cho đến khi rời trạng thái SITTING/NOT_WORN.",
    histSitting: "NGỒI HÔM NAY",
    histStanding: "ĐỨNG HÔM NAY",
    histWalking: "ĐI BỘ HÔM NAY",
    histNotWorn: "THÁO THIẾT BỊ",
    histBreaks: "LẦN NGHỈ HÔM NAY",
    histSub: "Từ nhật ký sự kiện",
    eventLogTitle: "Nhật ký hoạt động & cảnh báo",
    refreshBtn: "Làm mới",
    exportCsvBtn: "Xuất báo cáo CSV",
    rawReportSummary: "Xem log huấn luyện chi tiết",
    cmTitle: "Ma trận nhầm lẫn 4×4",
    fiTitle: "Top 8 Đặc trưng Quan trọng nhất",
    signalProofTitle: "Chứng minh Tín hiệu DSP & Chống gian lận",
    defaultPwdWarn: "Cảnh báo bảo mật: Trang Quản trị vẫn đang dùng mật khẩu mặc định (admin123). Hãy đổi mật khẩu trong Cài đặt trước khi trình diễn công khai.",
    changePwdNowBtn: "Đổi mật khẩu ngay",
    soundLockedStand: "Đứng dậy để tự tắt còi",
    colTime: "Thời gian",
    colEvent: "Sự kiện",
    colDetail: "Chi tiết",
    colActivity: "Tư thế",
    colSitting: "Đã ngồi",
    colSteps: "Bước",
    colAlert: "Cảnh báo",
    mlCollectTitle: "Hiệu chuẩn cảm biến & Thu thập dữ liệu",
    mlCollectSub: "Ghi phiên dữ liệu IMU có nhãn trên phần cứng ESP32 thật",
    demoIsolationNotice: "Chế độ Demo đang bật. Thu thập dữ liệu và hiệu chuẩn bị khóa để bảo vệ tập dữ liệu huấn luyện thật.",
    calibrateBtn: "Hiệu chuẩn tư thế đứng (đứng yên 2 giây)",
    lblStanding: "Đứng yên tự nhiên",
    lblSitting: "Ngồi đúng tư thế",
    lblWalking: "Đi bộ nhịp đều",
    lblNotWorn: "Tháo ra / đặt bàn",
    stopCollectBtn: "Dừng thu thập dữ liệu",
    collectNote: "Cần đủ 3 lớp bắt buộc (STANDING, SITTING, WALKING) + lớp tùy chọn NOT_WORN. Mỗi cửa sổ dài 2 giây, trượt 1 giây.",
    mlModelTitle: "Mô hình ML & Phần cứng ESP32",
    mlModelSub: "Phân loại Random Forest và trạng thái phần cứng",
    trainingWindows: "Số cửa sổ huấn luyện",
    trainBtn: "Huấn luyện / Cập nhật Mô hình ML",
    hwCalibration: "Hiệu chuẩn",
    hwEspControlled: "ESP32 điều khiển",
    dsSessionsTitle: "Các phiên đã ghi",
    colSession: "Phiên",
    colLabel: "Nhãn",
    colWindows: "Cửa sổ",
    colStarted: "Bắt đầu",
    clearDsBtn: "Xóa toàn bộ tập dữ liệu (giữ bản sao lưu)",
    trainReportTitle: "Báo cáo huấn luyện",
    trainReportSub: "Đánh giá StratifiedGroupKFold theo từng phiên",
    trainShortBtn: "Huấn luyện",
    setPolicyTitle: "Chính sách & Ngưỡng cảnh báo",
    setPolicySub: "Lưu bền vững tại DATA/settings.json qua các lần khởi động lại",
    setProfileLabel: "Hồ sơ Chính sách",
    setLvl1Label: "Mức 1 (giây)",
    setLvl2Label: "Mức 2 (giây)",
    setLvl3Label: "Mức 3 (giây)",
    setEnforcementLabel: "Hình thức Cảnh báo Mức 3",
    setMaxSnoozesLabel: "Số lần hoãn tối đa / chu kỳ",
    setSnoozeLabel: "Thời gian hoãn nhắc (1–15 phút)",
    setLvl1BreakLabel: "Mức 1 Đứng/vận động (giây)",
    setLvl2BreakLabel: "Mức 2 Thời gian đứng (giây)",
    setLvl2StepsLabel: "Mức 2 Số bước yêu cầu",
    setLvl3BreakLabel: "Mức 3 Thời gian hồi phục (giây)",
    setLvl3StepsLabel: "Mức 3 Số bước yêu cầu",
    setPauseNotWornLabel: "Tạm dừng đếm giờ ngồi khi NOT_WORN (tránh báo giả khi đặt bàn)",
    setSoundLabel: "Bật âm thanh nhắc nhở trên trình duyệt",
    setHwSyncLabel: "Đồng bộ cảnh báo lên còi & đèn LED cảnh báo của ESP32",
    setRuleFallbackLabel: "Dùng phân loại dự phòng theo góc nghiêng khi chưa có mô hình ML",
    saveSettingsBtn: "Lưu Cài đặt Chính sách",
    testAudioAlarmBtn: "Thử còi khẩn cấp (100% loa laptop)",
    setTransportTitle: "Kết nối phần cứng & Bảo mật",
    setTransportSub: "Chuyển cổng Serial / UDP / Demo ngay lập tức không cần khởi động lại",
    txKindLabel: "Nguồn dữ liệu",
    txSerialLabel: "Cổng Serial COM",
    scanPortsBtn: "Quét cổng",
    txUdpLabel: "Cổng UDP",
    applyTxBtn: "Áp dụng Kết nối",
    adminSecTitle: "Khóa PIN Quản trị khi Đặt lại (Tùy chọn)",
    adminSecDesc: "Mặc định tắt. Khi bật, thao tác đặt lại thủ công sẽ xác thực PIN phía server.",
    setAdminPinEnableLabel: "Yêu cầu mã PIN Quản trị (xác thực server) khi Đặt lại",
    setAdminPinLabel: "Mã PIN mới (4-16 ký tự, bỏ trống nếu giữ nguyên)",
    saveSecurityBtn: "Cập nhật Bảo mật PIN",
    footerMeta: "Suy luận IMU cục bộ · Serial / UDP / Bộ giả lập Demo · Bộ chính sách",
    fullscreenBtn: "Toàn màn hình",
    cancelBtn: "Hủy",
    adminModalTitle: "Xác thực PIN Quản trị",
    adminModalDesc: "Nhập mã PIN đã cấu hình để đặt lại đồng hồ ngồi.",
    adminPinLabel: "Mã PIN Quản trị",
    unlockBtn: "Xác thực & Đặt lại",
    views: {
      overview: ["TƯ THẾ / TỔNG QUAN", "Giám sát Tư thế & Nghỉ ngơi", "Theo dõi tư thế theo thời gian thực, nhắc nhở công thái học và tiến độ vận động"],
      analytics: ["TÍN HIỆU / CHUYỂN ĐỘNG", "Phân tích Chuyển động & Bộ phân loại", "Sóng IMU trực tiếp, xác suất lớp và bộ đếm bước"],
      history: ["HOẠT ĐỘNG / LỊCH SỬ", "Lịch sử Tư thế & Nghỉ ngơi Trong ngày", "Thời lượng theo từng tư thế, số lần nghỉ và nhật ký hệ thống"],
      dataset: ["PHÒNG THÍ NGHIỆM ML", "Dữ liệu & Huấn luyện Mô hình", "Hiệu chuẩn cảm biến, thu thập dữ liệu có nhãn và huấn luyện Random Forest"],
      settings: ["CHÍNH SÁCH / CẤU HÌNH", "Cài đặt, Hồ sơ & Kết nối", "Tùy chỉnh ngưỡng nhắc nhở, mục tiêu hồi phục theo cấp độ, cổng Serial/UDP và mã PIN"],
    },
    chartEmpty: "Đang chờ mẫu cảm biến... Hãy cắm ESP32 hoặc bật Mô phỏng Demo.",
    notWornPaused: "Chính sách tháo thiết bị: đang tạm dừng đếm giờ ngồi khi NOT_WORN.",
    notWornCounting: "Chính sách tháo thiết bị: vẫn tính NOT_WORN vào thời gian ngồi.",
    modelDefaultInfo: "Thu thập đủ 3 lớp bắt buộc (STANDING, SITTING, WALKING) + tùy chọn NOT_WORN (>= 2 phiên mỗi lớp) trước khi huấn luyện.",
    loadingHistory: "Đang tải lịch sử hoạt động...",
    emptyHistory: "Chưa có sự kiện nào hôm nay. Hãy bật Demo hoặc kết nối ESP32 để ghi nhận.",
    loadingDataset: "Đang tải danh sách phiên dữ liệu...",
    emptyDataset: "Chưa có phiên dữ liệu nào. Hãy hiệu chuẩn phần cứng thật và thu thập ở trên.",
    deleteBtn: "Xóa",
    confirmDeleteSession: (id) => `Xóa phiên #${id}?`,
    confirmClearDataset: "Xóa toàn bộ tập dữ liệu? Bản sao lưu CSV vẫn được giữ trong DATA/.",
    themeDark: "Giao diện: Tối",
    themeLight: "Giao diện: Sáng",
    soundOn: "Âm thanh: BẬT",
    soundOff: "Âm thanh: TẮT",
    soundBlocked: "Âm thanh: Nhấn để bật",
    profStandardOffice: "Văn phòng chuẩn (30 / 45 / 60 phút)",
    profPomodoro: "Pomodoro Công thái học (20 / 25 / 30 phút)",
    profStrictFocus: "Tập trung nghiêm ngặt (25 / 35 / 45 phút)",
    profShowcaseDemo: "Trình diễn nhanh (10 / 15 / 20 giây)",
    profCustom: "Chính sách tùy chỉnh",
    enfGentleModal: "Hộp thoại nhắc nhẹ nhàng (Khuyên dùng)",
    enfLockdown: "Khóa màn hình tập trung nghiêm ngặt",
    enfPassiveBanner: "Chỉ hiện biểu ngữ phía trên",
    txSerialOpt: "Cổng USB Serial (115200 baud)",
    txUdpOpt: "Wi-Fi UDP",
    txDemoOpt: "Bộ giả lập Trình diễn Demo",
    txPortPlaceholder: "-- Chọn cổng đã quét --",
  },
};

function t(key) {
  return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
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

function fmtDurationShort(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const r = sec % 60;
  return r ? `${m}m${r}s` : `${m}m`;
}

function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------------- THEME & LANGUAGE ---------------- */
function applyTheme(theme) {
  currentTheme = theme === "light" ? "light" : "dark";
  localStorage.setItem("sb_theme", currentTheme);
  document.documentElement.setAttribute("data-theme", currentTheme);
  if ($("themeToggle")) {
    $("themeToggle").textContent = currentTheme === "light" ? t("themeLight") : t("themeDark");
  }
  chartDirty = true;
}

function applyLanguage(lang) {
  currentLang = lang === "vi" ? "vi" : "en";
  localStorage.setItem("sb_lang", currentLang);
  document.documentElement.lang = currentLang;
  if ($("langToggle")) {
    $("langToggle").textContent = currentLang === "vi" ? "VI" : "EN";
  }
  if ($("themeToggle")) {
    $("themeToggle").textContent = currentTheme === "light" ? t("themeLight") : t("themeDark");
  }
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (I18N[currentLang][k]) el.textContent = I18N[currentLang][k];
  });
  const viewTuple = I18N[currentLang].views[currentView] || I18N[currentLang].views.overview;
  $("viewEyebrow").textContent = viewTuple[0];
  $("viewTitle").textContent = viewTuple[1];
  $("viewSubtitle").textContent = viewTuple[2];

  if (latestState) render(latestState);
  if (currentView === "history") loadHistory();
  if (currentView === "dataset") loadDataset();
  chartDirty = true;
}

$("themeToggle").addEventListener("click", () => applyTheme(currentTheme === "dark" ? "light" : "dark"));
$("langToggle").addEventListener("click", () => applyLanguage(currentLang === "en" ? "vi" : "en"));

/* ---------------- NAVIGATION ---------------- */
function showView(name) {
  if (!I18N.en.views[name]) name = "overview";
  currentView = name;
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
  document.querySelectorAll(".nav-item, .mobile-nav-item").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
  const viewTuple = I18N[currentLang].views[name];
  $("viewEyebrow").textContent = viewTuple[0];
  $("viewTitle").textContent = viewTuple[1];
  $("viewSubtitle").textContent = viewTuple[2];
  clearInterval(historyTimer);
  if (name === "history") {
    loadHistory();
    historyTimer = setInterval(loadHistory, 10000);
  }
  if (name === "dataset") loadDataset();
  if (name === "settings") loadSettingsIntoForm();
  chartDirty = true;
}

document.querySelectorAll(".nav-item, .mobile-nav-item").forEach((a) => {
  a.addEventListener("click", (e) => {
    e.preventDefault();
    location.hash = a.dataset.view;
  });
});
window.addEventListener("hashchange", () => showView(location.hash.slice(1)));

/* ---------------- WEB AUDIO (ACCURATE STATE) ---------------- */
let audioCtx = null;
let sirenTimer = null;
let sirenMuted = false;

function getAudioContext() {
  if (!audioCtx) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioCtor) audioCtx = new AudioCtor();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function updateMuteButtonText() {
  const btn = $("lockoutMuteBtn");
  const btnText = $("muteText");
  if (!btnText) return;
  const lvl = latestState?.alert_level || 0;
  const pausedByRecovery = !!(latestState?.recovery_active || latestState?.activity === "STANDING" || latestState?.activity === "WALKING");
  if (lvl >= 3 && !pausedByRecovery) {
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
    if (!ctx) return;
    if (ctx.state === "running") {
      const notes = [523.25, 659.25];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.14);
        gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.14);
        osc.stop(ctx.currentTime + i * 0.14 + 0.38);
      });
    }
    updateMuteButtonText();
  } catch (e) {}
}

function playSirenPulse() {
  if (sirenMuted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "running") {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(820, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1180, ctx.currentTime + 0.25);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.32);
    }
    updateMuteButtonText();
  } catch (e) {}
}

function startAlertAudio(enforcement, soundEnabled) {
  if (!soundEnabled || sirenMuted) {
    updateMuteButtonText();
    return;
  }
  if (enforcement === "lockdown") {
    if (!sirenTimer) {
      playSirenPulse();
      sirenTimer = setInterval(playSirenPulse, 1400);
    }
  } else {
    playGentleChime();
  }
}

function stopAlertAudio() {
  if (sirenTimer) {
    clearInterval(sirenTimer);
    sirenTimer = null;
  }
}

/* ---------------- FOCUS TRAP & DIALOG ACCESSIBILITY (UX-06) ---------------- */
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
    if (activeDialogEl.id === "adminModal") {
      closeAdminModal();
    } else if (activeDialogEl.id === "lockoutOverlay") {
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

/* ---------------- LEVEL 3 ALERT / LOCKDOWN OVERLAY ---------------- */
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

function formatRecoveryTargetLabel(targetSec, targetSteps, lang = currentLang) {
  if (targetSteps > 0) {
    return lang === "vi"
      ? `${targetSec}s đứng/đi + ${targetSteps} bước`
      : `${targetSec}s move + ${targetSteps} steps`;
  }
  return lang === "vi" ? `${targetSec}s đứng/vận động` : `${targetSec}s stand/move`;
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

  const pausedByRecovery = recActive || s.activity === "STANDING" || s.activity === "WALKING";
  if (pausedByRecovery) {
    stopAlertAudio();
  }

  const showBanner = !suspended && ((lvl >= 1 && lvl < 3) || (lvl >= 3 && (enforcement === "passive_banner" || dismissedAlertCycle)));
  if (passiveBanner) {
    passiveBanner.classList.toggle("show", showBanner);
    if (showBanner) {
      const goalTxt = formatRecoveryTargetLabel(targetSec, targetSteps);
      $("passiveAlertTitle").textContent = recActive
        ? (currentLang === "vi" ? `Đang hồi phục (Mức ${lvl}) · Đã tắt còi` : `Recovering (Level ${lvl}) · Alarms muted`)
        : (currentLang === "vi" ? `Nhắc nhở Nghỉ ngơi (Mức ${lvl})` : `Active Break Reminder (Level ${lvl})`);
      if (graceSec > 0) {
        $("passiveAlertDesc").textContent = currentLang === "vi"
          ? `Ngồi xuống lại! Đứng dậy trong ${graceSec}s để giữ tiến độ (${recSec}/${targetSec}s).`
          : `Seated! Stand up within ${graceSec}s to keep progress (${recSec}/${targetSec}s).`;
      } else if (recActive) {
        $("passiveAlertDesc").textContent = currentLang === "vi"
          ? `Tiến độ: ${recSec}/${targetSec}s${targetSteps > 0 ? ` · ${steps}/${targetSteps} bước` : ""}. Đứng/đi bộ đến khi xong.`
          : `Progress: ${recSec}/${targetSec}s${targetSteps > 0 ? ` · ${steps}/${targetSteps} steps` : ""}. Keep moving until complete.`;
      } else {
        $("passiveAlertDesc").textContent = currentLang === "vi"
          ? `Bạn đã ngồi ${fmtTime(s.sitting_seconds)}. Yêu cầu: ${goalTxt} (tự tắt còi khi đứng dậy).`
          : `Seated for ${fmtTime(s.sitting_seconds)}. Required: ${goalTxt} (auto-mutes while standing).`;
      }

      const bSnooze = $("bannerSnoozeBtn");
      if (bSnooze) {
        const canSnooze = lvl >= 1 && lvl < 3 && snoozeLeft > 0 && (s.snooze_remaining_sec || 0) <= 0;
        bSnooze.hidden = lvl >= 3 || snoozeMax <= 0;
        bSnooze.disabled = !canSnooze;
        bSnooze.textContent = currentLang === "vi"
          ? `Hoãn (${snoozeLeft}/${snoozeMax})`
          : `Snooze (${snoozeLeft}/${snoozeMax})`;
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
      if (!pausedByRecovery) {
        startAlertAudio(enforcement, !!st.sound_enabled);
      } else {
        updateMuteButtonText();
      }
      openDialog(overlay, isStrict ? $("lockoutFullscreenBtn") : $("lockoutMuteBtn"));
      if (isStrict && overlay.requestFullscreen && !document.fullscreenElement) {
        overlay.requestFullscreen().catch(() => {});
      }
    } else if (!pausedByRecovery && !sirenMuted && st.sound_enabled && !sirenTimer && enforcement === "lockdown") {
      startAlertAudio(enforcement, true);
    }

    $("lockoutBadgeText").textContent = recActive
      ? (currentLang === "vi" ? "ĐANG HỒI PHỤC · CÒI ĐÃ TẮT" : "RECOVERING · ALARMS MUTED")
      : isStrict
        ? (currentLang === "vi" ? "CẢNH BÁO MỨC 3: CƯỠNG ÉP NGHIÊM NGẶT" : "LEVEL 3: STRICT FOCUS LOCKDOWN")
        : (currentLang === "vi" ? "MỨC 3: BẮT BUỘC HỒI PHỤC" : "LEVEL 3: PHYSICAL RECOVERY REQUIRED");

    $("lockoutTitle").textContent = recActive
      ? (currentLang === "vi" ? "TIẾP TỤC ĐỨNG & VẬN ĐỘNG ĐỂ MỞ KHÓA" : "KEEP MOVING TO COMPLETE RECOVERY")
      : isStrict
        ? (currentLang === "vi" ? "KHÓA MÀN HÌNH — BẮT BUỘC VẬN ĐỘNG" : "LOCKDOWN — PHYSICAL RECOVERY REQUIRED")
        : (currentLang === "vi" ? "Đã đến lúc đứng dậy hồi phục" : "Time for Physical Recovery");

    const goalTxt = formatRecoveryTargetLabel(targetSec, targetSteps);
    $("lockoutDesc").textContent = currentLang === "vi"
      ? `Bạn đã ngồi liên tục ${fmtTime(s.sitting_seconds)}. Hoàn thành ${goalTxt} để mở khóa tự động (cấm hoãn & bỏ qua ở Mức 3; còi tự tắt khi đứng dậy).`
      : `You have sat continuously for ${fmtTime(s.sitting_seconds)}. Complete ${goalTxt} to unlock automatically (no snooze/skip at Level 3; alarms mute while standing).`;

    $("lockoutStepCount").textContent = `${recSec}s`;
    $("lockoutStepTarget").textContent = targetSteps > 0
      ? (currentLang === "vi" ? `/ ${targetSec}s · ${steps}/${targetSteps} BƯỚC` : `/ ${targetSec}s · ${steps}/${targetSteps} STEPS`)
      : `/ ${targetSec}s`;
    const timeRatio = Math.min(1, recSec / Math.max(1, targetSec));
    const stepRatio = targetSteps > 0 ? Math.min(1, steps / Math.max(1, targetSteps)) : 1;
    const progress = targetSteps > 0 ? (0.5 * timeRatio + 0.5 * stepRatio) : timeRatio;
    $("lockoutRingProgress").style.strokeDashoffset = 477.5 * (1 - progress);
    updateMuteButtonText();

    const graceBanner = $("lockoutGraceBanner");
    if (graceBanner) {
      graceBanner.hidden = graceSec <= 0;
      if (graceSec > 0) {
        $("lockoutGraceText").textContent = currentLang === "vi"
          ? `Ngồi xuống sớm! Đứng dậy trong ${graceSec}s nếu không tiến độ nghỉ (${recSec}s) sẽ bị xóa về 0.`
          : `Seated early! Stand up within ${graceSec}s or recovery progress (${recSec}s) resets to 0.`;
        $("lockoutGraceFill").style.width = `${Math.max(0, Math.min(100, (graceSec / 5) * 100))}%`;
      }
    }

    const postureText = $("lockoutPostureText");
    if (graceSec > 0) {
      postureText.textContent = currentLang === "vi"
        ? `VỪA NGỒI XUỐNG! ĐỨNG DẬY TRONG ${graceSec}S ĐỂ GIỮ TIẾN ĐỘ`
        : `SEATED! STAND UP WITHIN ${graceSec}S TO KEEP PROGRESS`;
    } else if (s.activity === "WALKING") {
      postureText.textContent = currentLang === "vi"
        ? `ĐANG ĐI BỘ · ${recSec}/${targetSec}S${targetSteps > 0 ? ` · ${steps}/${targetSteps} BƯỚC` : ""} (TẮT CÒI)`
        : `WALKING · ${recSec}/${targetSec}S${targetSteps > 0 ? ` · ${steps}/${targetSteps} STEPS` : ""} (MUTED)`;
    } else if (s.activity === "STANDING") {
      postureText.textContent = currentLang === "vi"
        ? (targetSteps > 0 ? `ĐANG ĐỨNG (${recSec}/${targetSec}S) · CẦN THÊM ${Math.max(0, targetSteps - steps)} BƯỚC` : `ĐANG ĐỨNG (${recSec}/${targetSec}S) · TẮT CÒI`)
        : (targetSteps > 0 ? `STANDING (${recSec}/${targetSec}S) · WALK ${Math.max(0, targetSteps - steps)} MORE STEPS` : `STANDING (${recSec}/${targetSec}S) · MUTED`);
    } else if (s.activity === "NOT_WORN") {
      postureText.textContent = currentLang === "vi" ? "ĐANG THÁO THIẾT BỊ" : "DEVICE NOT WORN";
    } else {
      postureText.textContent = currentLang === "vi"
        ? "ĐANG NGỒI: ĐỨNG DẬY ĐỂ TẮT CÒI & BẮT ĐẦU HỒI PHỤC"
        : "SITTING: STAND UP TO AUTO-MUTE & RECOVER";
    }
  } else if (isLockoutActive) {
    closeLockoutOverlay(!suspended && lvl === 0);
  }
}

/* ---------------- CONNECTION & COACHING HELPERS ---------------- */
function setConnectionStatus(s) {
  const pill = $("connectionPill");
  const txt = $("connectionText");
  const sideDot = $("sideDot");
  const sideConn = $("sideConnection");
  const dot = pill ? pill.querySelector(".dot") : null;

  if (!serverOnline) {
    if (dot) dot.className = "dot";
    if (txt) txt.textContent = currentLang === "vi" ? "SERVER NGOẠI TUYẾN" : "SERVER OFFLINE";
    if (sideDot) sideDot.className = "dot";
    if (sideConn) sideConn.textContent = currentLang === "vi" ? "Mất kết nối máy chủ" : "Server unreachable";
    $("mpuStatus").textContent = currentLang === "vi" ? "Ngoại tuyến" : "Offline";
    return;
  }

  const demo = !!(s && s.demo_mode);
  const ok = !!(s && s.connected);
  const hz = Number(s?.actual_hz || 0);
  const infMs = Number(s?.inference_ms || 0);
  const ageMs = s?.packet_age_ms;

  const perfPill = $("telemetryPerfPill");
  if (perfPill) {
    if (demo || ok) {
      const ageTxt = ageMs != null ? ` · ${ageMs} ms` : "";
      perfPill.textContent = `${hz.toFixed(1)} Hz · RF ${infMs.toFixed(1)} ms${ageTxt}`;
      perfPill.classList.toggle("warn", !demo && ok && hz > 0 && hz < 35);
    } else {
      perfPill.textContent = "-- Hz · RF -- ms";
      perfPill.classList.remove("warn");
    }
  }

  if (demo) {
    if (dot) dot.className = "dot demo";
    if (txt) txt.textContent = "DEMO SIMULATOR";
    if (sideDot) sideDot.className = "dot demo";
    if (sideConn) sideConn.textContent = currentLang === "vi" ? "Bộ giả lập 50 Hz" : "50 Hz Simulator";
    $("mpuStatus").textContent = `${hz.toFixed(1)} Hz · ${infMs.toFixed(1)} ms`;
  } else if (ok) {
    if (dot) dot.className = "dot online";
    if (txt) txt.textContent = currentLang === "vi" ? "ESP32 ĐÃ KẾT NỐI" : "ESP32 CONNECTED";
    if (sideDot) sideDot.className = "dot online";
    if (sideConn) sideConn.textContent = `${s.transport || "Link"} active`;
    $("mpuStatus").textContent = `${hz.toFixed(1)} Hz · ${infMs.toFixed(1)} ms`;
  } else {
    if (dot) dot.className = "dot";
    if (txt) txt.textContent = currentLang === "vi" ? "CHƯA KẾT NỐI ESP32" : "HARDWARE DISCONNECTED";
    if (sideDot) sideDot.className = "dot";
    if (sideConn) sideConn.textContent = t("waitingDevice");
    $("mpuStatus").textContent = currentLang === "vi" ? "Đang chờ" : "Waiting";
  }
}

function updateCoaching(s) {
  const head = $("coachingHeadline");
  const tip = $("coachingTip");
  if (!head || !tip) return;
  const act = s.activity || "UNKNOWN";
  const lvl = s.alert_level || 0;

  if (!s.connected && !s.demo_mode) {
    head.textContent = currentLang === "vi" ? "Chế độ chờ kết nối" : "Standby mode";
    tip.textContent = currentLang === "vi"
      ? "Cắm ESP32 qua USB/Wi-Fi hoặc nhấn 'Bật Mô phỏng Demo' phía trên để trình diễn."
      : "Connect your ESP32 via USB/UDP or click 'Start Demo Simulator' above to preview.";
    return;
  }
  if ((s.snooze_remaining_sec || 0) > 0) {
    head.textContent = currentLang === "vi" ? `Đang hoãn nhắc (${fmtTime(s.snooze_remaining_sec)})` : `Snoozed (${fmtTime(s.snooze_remaining_sec)} left)`;
    tip.textContent = currentLang === "vi"
      ? "Cảnh báo tạm hoãn. Hãy tranh thủ thả lỏng vai và chớp mắt nhìn xa."
      : "Reminder snoozed. Relax your shoulders and look 6 meters away for 20 seconds.";
    return;
  }
  if (act === "NOT_WORN") {
    head.textContent = currentLang === "vi" ? "Thiết bị đang tháo ra" : "Sensor is off-body";
    tip.textContent = s.settings?.pause_on_not_worn
      ? (currentLang === "vi" ? "Đồng hồ ngồi đang tạm dừng để không báo nhầm khi đặt bàn." : "Sitting timer is paused so resting the sensor on a desk will not alert.")
      : (currentLang === "vi" ? "Chế độ tạm dừng khi tháo đang tắt trong Cài đặt." : "Pause-on-Not-Worn is disabled in Settings.");
    return;
  }
  if (lvl >= 2) {
    const goalTxt = formatRecoveryTargetLabel(s.recovery_target_sec || 90, s.recovery_target_steps || 0);
    head.textContent = currentLang === "vi" ? "Cần đứng dậy hồi phục ngay" : "Physical recovery required now";
    tip.textContent = currentLang === "vi"
      ? `Thực hiện ${goalTxt}. Còi tự tắt ngay khi đứng dậy và đồng hồ sẽ đặt lại khi hoàn tất.`
      : `Complete ${goalTxt}. Alarms auto-mute when standing and reset once finished.`;
    return;
  }
  if (act === "WALKING" || act === "STANDING") {
    head.textContent = currentLang === "vi" ? "Tư thế năng động tốt" : "Active posture detected";
    tip.textContent = currentLang === "vi"
      ? "Tuyệt vời! Bạn đang đứng hoặc di chuyển giúp giảm áp lực cột sống."
      : "Great posture. Standing and walking keep spinal load low and reset sedentary stress.";
    return;
  }
  head.textContent = currentLang === "vi" ? "Đang theo dõi tư thế ngồi" : "Monitoring seated posture";
  tip.textContent = currentLang === "vi"
    ? "Giữ màn hình ngang tầm mắt, lưng tựa nhẹ và chân chạm sàn."
    : "Keep your screen at eye level, shoulders relaxed, and feet flat on the floor.";
}

/* ---------------- MAIN RENDER ---------------- */
function render(s) {
  latestState = s;
  const st = s.settings || {};
  setConnectionStatus(s);

  // Demo controls sync
  const isDemo = !!s.demo_mode;
  $("demoToggleBtn").textContent = isDemo ? t("stopDemoBtn") : t("startDemoBtn");
  $("demoToggleBtn").className = isDemo ? "button button-danger" : "button button-primary";
  $("demoStatusDesc").textContent = isDemo ? t("demoDescActive") : t("demoDescInactive");
  $("demoControls").hidden = !isDemo;
  $("demoIsolationBanner").hidden = !isDemo;
  document.querySelectorAll("[data-demo-posture]").forEach((btn) => {
    btn.classList.toggle("is-active", isDemo && btn.dataset.demoPosture === s.activity);
  });

  // Disable collection & calibration buttons while in Demo Mode (SYS-04)
  $("calibrateBtn").disabled = isDemo || !!s.calibrating;
  document.querySelectorAll("[data-label]").forEach((b) => {
    b.disabled = isDemo;
    b.classList.toggle("recording", !isDemo && b.dataset.label === s.collection_label);
  });
  $("stopCollection").disabled = isDemo;

  // Onboarding banner & Default admin password security banner
  const showOnboarding = !isDemo && (!s.calibrated || !s.model_loaded);
  $("calibBanner").classList.toggle("show", showOnboarding);
  if (showOnboarding) {
    if (!s.calibrated) {
      $("calibBannerText").textContent = currentLang === "vi"
        ? "Chưa hiệu chuẩn cảm biến. Hãy hiệu chuẩn trong ML Lab hoặc bật Mô phỏng Demo để trải nghiệm ngay."
        : "Sensor not calibrated yet. Open ML Lab to calibrate hardware, or start the Demo Simulator.";
    } else {
      $("calibBannerText").textContent = currentLang === "vi"
        ? "Chưa có mô hình ML (đang dùng góc nghiêng dự phòng). Hãy thu thập và huấn luyện trong ML Lab hoặc bật Demo."
        : "No ML model trained yet (rule-based tilt fallback active). Train in ML Lab or start Demo Simulator.";
    }
  }
  const pwdBanner = $("defaultPwdBanner");
  if (pwdBanner) {
    pwdBanner.classList.toggle("show", !!s.default_admin_password && !defaultPwdDismissed);
  }

  // Posture card
  const act = s.activity || "UNKNOWN";
  $("activity").textContent = act;
  $("activity").style.color = COLORS[act] || "var(--text)";

  const infMap = {
    ml_model: currentLang === "vi" ? "Mô hình ML" : "ML MODEL",
    rule_fallback: currentLang === "vi" ? "Dự phòng góc" : "RULE FALLBACK",
    none: currentLang === "vi" ? "Chờ tín hiệu" : "STANDBY",
  };
  $("inferenceModeTag").textContent = infMap[s.inference_mode] || "STANDBY";
  $("confidence").textContent = (s.inference_mode && s.inference_mode !== "none")
    ? `${currentLang === "vi" ? "Cửa sổ gần nhất" : "Last window"}: ${s.raw_activity || "--"} · ${((s.confidence || 0) * 100).toFixed(1)}%`
    : (currentLang === "vi" ? "Đang chờ dữ liệu cảm biến" : "Waiting for sensor telemetry");

  // NOT_WORN transparency (UX-14)
  const nwNote = $("notWornNote");
  if (act === "NOT_WORN" || (s.not_worn_seconds || 0) > 0) {
    const baseText = st.pause_on_not_worn ? t("notWornPaused") : t("notWornCounting");
    nwNote.textContent = `${baseText} (${fmtTime(s.not_worn_seconds || 0)})`;
  } else {
    nwNote.textContent = "";
  }

  // Sitting timer & policy progress
  const l1 = st.lvl1_sec || 1800;
  const l2 = st.lvl2_sec || 2700;
  const l3 = st.lvl3_sec || 3600;
  $("sittingTime").textContent = fmtTime(s.sitting_seconds);
  $("sittingProgress").style.width = `${Math.min(100, ((s.sitting_seconds || 0) / Math.max(1, l3)) * 100)}%`;
  $("sittingThresholds").textContent = `${currentLang === "vi" ? "Ngưỡng" : "Thresholds"}: L1 ${fmtDurationShort(l1)} · L2 ${fmtDurationShort(l2)} · L3 ${fmtDurationShort(l3)}`;
  const profileBadgeMap = {
    standard_office: "OFFICE",
    pomodoro: "POMODORO",
    strict_focus: "STRICT",
    showcase_demo: "SHOWCASE",
    custom: "CUSTOM",
  };
  $("activeProfileTag").textContent = profileBadgeMap[st.profile] || String(st.profile || "OFFICE").toUpperCase();
  if ($("quickProfileSelect") && st.profile && $("quickProfileSelect").value !== st.profile) {
    $("quickProfileSelect").value = st.profile;
  }

  // Recovery, Steps & Alert cards
  const lvl = s.alert_level || 0;
  const recSec = s.recovery_seconds || 0;
  const targetSec = s.recovery_target_sec || st.lvl1_break_sec || 60;
  const targetSteps = s.recovery_target_steps || 0;
  const stepsReset = s.steps_since_reset || 0;
  const snoozeLeft = s.snooze_remaining_count ?? 0;
  const snoozeMax = s.snooze_max ?? (st.max_snoozes ?? 2);

  $("steps").textContent = (s.steps_total || 0).toLocaleString();
  $("stepsGoalTag").textContent = targetSteps > 0
    ? `${targetSec}s · ${targetSteps} ${currentLang === "vi" ? "BƯỚC" : "STEPS"}`
    : `${currentLang === "vi" ? "MỤC TIÊU" : "GOAL"} ${targetSec}s`;
  $("stepsSub").textContent = targetSteps > 0
    ? `${currentLang === "vi" ? "Hồi phục" : "Recovery"}: ${recSec}/${targetSec}s · ${stepsReset}/${targetSteps}`
    : `${currentLang === "vi" ? "Hồi phục" : "Recovery"}: ${recSec}/${targetSec}s`;

  const qSnooze = $("quickSnoozeBtn");
  if (qSnooze) {
    const canSnooze = lvl >= 1 && lvl < 3 && snoozeLeft > 0 && (s.snooze_remaining_sec || 0) <= 0;
    qSnooze.disabled = !canSnooze;
    qSnooze.textContent = currentLang === "vi"
      ? `Hoãn (${snoozeLeft}/${snoozeMax})`
      : `Snooze (${snoozeLeft}/${snoozeMax})`;
  }

  $("alertLevel").textContent = `${currentLang === "vi" ? "MỨC" : "LEVEL"} ${lvl}`;
  $("alertLevel").style.color = lvl >= 3 ? "var(--status-danger)" : lvl >= 1 ? "var(--status-sitting)" : "var(--status-standing)";
  $("enforcementTag").textContent = String(st.enforcement || "gentle_modal").replace("_", " ").toUpperCase();
  if ($("resetBtn")) $("resetBtn").hidden = false;
  if (s.lockdown_suspended) {
    $("alertText").textContent = currentLang === "vi" ? "Tạm mở khóa do mất kết nối thiết bị" : "Lockdown suspended (hardware disconnected)";
  } else if ((s.snooze_remaining_sec || 0) > 0) {
    $("alertText").textContent = currentLang === "vi" ? `Đang hoãn (${snoozeLeft}/${snoozeMax} lượt còn): ${fmtTime(s.snooze_remaining_sec)}` : `Snoozed (${snoozeLeft}/${snoozeMax} left): ${fmtTime(s.snooze_remaining_sec)}`;
  } else if ((s.recovery_grace_sec || 0) > 0) {
    $("alertText").textContent = currentLang === "vi" ? `Ngồi xuống lại! Đứng trong ${s.recovery_grace_sec}s để giữ tiến độ` : `Seated! Stand within ${s.recovery_grace_sec}s to keep progress`;
  } else if (s.recovery_active) {
    $("alertText").textContent = currentLang === "vi"
      ? `Đang hồi phục (còi tắt): ${recSec}/${targetSec}s${targetSteps > 0 ? ` · ${stepsReset}/${targetSteps} bước` : ""}`
      : `Recovering (muted): ${recSec}/${targetSec}s${targetSteps > 0 ? ` · ${stepsReset}/${targetSteps} steps` : ""}`;
  } else if (!s.alert) {
    $("alertText").textContent = currentLang === "vi" ? "Hệ thống bình thường" : "System normal";
  } else {
    $("alertText").textContent = currentLang === "vi"
      ? `Nhắc nhở Mức ${lvl}: ${formatRecoveryTargetLabel(targetSec, targetSteps)}`
      : `Level ${lvl} alert: ${formatRecoveryTargetLabel(targetSec, targetSteps)}`;
  }

  $("sensorReadout").textContent = `Acc: ${(s.acc_mag || 0).toFixed(2)} m/s² · Gyro: ${(s.gyro_mag || 0).toFixed(1)} °/s`;
  updateCoaching(s);

  // ML Lab status (with SYS-10 null reset!)
  $("transportTag").textContent = (s.transport || "SERIAL").toUpperCase();
  $("modelBadge").textContent = s.training ? "TRAINING..." : s.model_loaded ? "MODEL READY" : "NO MODEL";
  $("modelBadge").classList.toggle("ready", !!s.model_loaded);
  $("modelTitle").textContent = s.model_loaded
    ? (currentLang === "vi" ? "Random Forest đang hoạt động" : "Random Forest active")
    : (currentLang === "vi" ? "Chưa có mô hình đã huấn luyện" : "Collect training data");
  $("modelMessage").textContent = s.message || "";
  if (s.model_info) {
    const acc = s.model_info.accuracy != null ? `${(s.model_info.accuracy * 100).toFixed(1)}%` : "--";
    $("modelInfo").textContent = `Trained ${s.model_info.trained_at || "?"} · eval accuracy ${acc} · ${s.model_info.evaluation || ""}`;
  } else {
    $("modelInfo").textContent = t("modelDefaultInfo");
  }
  $("trainingRows").textContent = s.training_rows || 0;
  $("trainingProgress").style.width = `${Math.min(100, ((s.training_rows || 0) / 600) * 100)}%`;
  $("collectIndicator").textContent = s.collection_label ? `REC ${s.collection_label}` : "IDLE";
  $("calibStatus").textContent = s.calibrating
    ? (currentLang === "vi" ? "Đang hiệu chuẩn..." : "Calibrating...")
    : s.calibrated
      ? (currentLang === "vi" ? "Đã hiệu chuẩn" : "Calibrated")
      : (currentLang === "vi" ? "Chưa hiệu chuẩn" : "Not calibrated");
  $("vibeStatus").textContent = s.vibe ? "ON (filtered)" : "Off";

  // Analytics
  $("accNow").textContent = `${(s.acc_mag || 0).toFixed(2)} m/s²`;
  $("gyroNow").textContent = `${(s.gyro_mag || 0).toFixed(1)} °/s`;
  $("rawBadge").textContent = s.raw_activity || "--";
  $("stableAct").textContent = act;
  $("anInfModeVal").textContent = infMap[s.inference_mode] || "--";
  $("pitchRoll").textContent = s.pitch != null ? `${s.pitch.toFixed(1)}° / ${s.roll.toFixed(1)}°` : "--";
  $("tiltRef").textContent = s.tilt != null ? `${s.tilt.toFixed(1)}°` : "--";

  const needle = $("tiltNeedleLine");
  const tip = $("tiltNeedleTip");
  const tiltAngleEl = $("tiltGaugeAngle");
  const tiltZoneEl = $("tiltGaugeZone");
  if (needle && tip && tiltAngleEl && tiltZoneEl) {
    if (s.tilt != null) {
      const deg = Math.max(0, Math.min(115, Number(s.tilt)));
      const rad = (deg * Math.PI) / 180;
      const x2 = 46 + 78 * Math.sin(rad);
      const y2 = 108 - 78 * Math.cos(rad);
      needle.setAttribute("x2", x2.toFixed(1));
      needle.setAttribute("y2", y2.toFixed(1));
      tip.setAttribute("cx", x2.toFixed(1));
      tip.setAttribute("cy", y2.toFixed(1));
      const color = deg < 25 ? "var(--status-standing)" : deg >= 55 ? "var(--status-sitting)" : "var(--status-walking)";
      needle.setAttribute("stroke", color);
      tip.setAttribute("fill", color);
      tiltAngleEl.textContent = `${Number(s.tilt).toFixed(1)}°`;
      tiltZoneEl.textContent = deg < 25 ? "STAND ZONE" : deg >= 55 ? "SIT ZONE" : "TRANSITION";
      tiltZoneEl.classList.toggle("active", deg >= 55);
    } else {
      needle.setAttribute("x2", "46");
      needle.setAttribute("y2", "30");
      tip.setAttribute("cx", "46");
      tip.setAttribute("cy", "30");
      needle.setAttribute("stroke", "var(--accent)");
      tip.setAttribute("fill", "var(--accent)");
      tiltAngleEl.textContent = "--°";
      tiltZoneEl.textContent = "STANDBY";
      tiltZoneEl.classList.remove("active");
    }
  }
  $("stepsDetected").textContent = s.steps_detected || 0;
  $("stepsSinceReset").textContent = targetSteps > 0
    ? `${recSec}/${targetSec}s · ${stepsReset}/${targetSteps} ${currentLang === "vi" ? "bước" : "steps"}`
    : `${recSec} / ${targetSec}s`;

  const gaitPct = Math.round(Math.max(0, Math.min(1, s.gait_band_ratio || 0)) * 100);
  const domHz = Number(s.dom_freq_hz || 0);
  if ($("gaitBandVal")) {
    $("gaitBandVal").textContent = `${gaitPct}% · ${domHz > 0 ? domHz.toFixed(1) : "--"} Hz`;
  }
  if ($("gaitBandFill")) {
    $("gaitBandFill").style.width = `${gaitPct}%`;
  }
  const vibeBadge = $("vibeGuardBadge");
  if (vibeBadge) {
    const vibeOn = !!(s.vibe || s.vibe_guard_active);
    vibeBadge.classList.toggle("active", vibeOn);
    vibeBadge.textContent = vibeOn
      ? (currentLang === "vi" ? "Lọc rung còi: BẬT (1.6 m/s²)" : "Vibe Guard: ACTIVE (1.6 m/s²)")
      : (currentLang === "vi" ? "Lọc rung còi: CHỜ (1.0 m/s²)" : "Vibe Guard: STANDBY (1.0 m/s²)");
  }
  const graceBadge = $("sitGraceBadge");
  if (graceBadge) {
    const gSec = s.recovery_grace_sec || 0;
    graceBadge.classList.toggle("danger", gSec > 0);
    graceBadge.textContent = gSec > 0
      ? (currentLang === "vi" ? `Ngồi lại! Reset sau ${gSec}s` : `Seated! Reset in ${gSec}s`)
      : (currentLang === "vi" ? "Chống ngồi lại: 5s Sẵn sàng" : "Sit Grace: 5s READY");
  }

  const probs = s.probabilities || {};
  $("probBars").innerHTML = ["STANDING", "SITTING", "WALKING", "NOT_WORN"].map((k) => {
    const p = (probs[k] || 0) * 100;
    return `<div class="prob-row"><span>${k}</span><div class="prob-track"><div style="width:${p.toFixed(1)}%;background:${COLORS[k]}"></div></div><b>${p.toFixed(0)}%</b></div>`;
  }).join("");

  updateLockout(s);
}

/* ---------------- LIVE CHARTS ---------------- */
function getCssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function drawLine(canvas, data, colorVar, minFloor, maxFloor) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (!w || !h) return;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const gridColor = getCssVar("--chart-grid", "rgba(148,184,166,0.22)");
  const textColor = getCssVar("--chart-text", "#94b8a6");
  const strokeColor = getCssVar(colorVar, "#2ee59d");

  const pad = { l: 42, r: 10, t: 12, b: 14 };
  const cw = w - pad.l - pad.r;
  const ch = h - pad.t - pad.b;

  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (ch * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(w - pad.r, y);
    ctx.stroke();
  }
  if (data.length < 2) {
    ctx.fillStyle = textColor;
    ctx.font = "12px sans-serif";
    ctx.fillText(t("chartEmpty"), pad.l + 6, h / 2);
    return;
  }
  let min = Math.min(minFloor, ...data);
  let max = Math.max(maxFloor, ...data);
  if (max - min < 1) max = min + 1;

  ctx.fillStyle = textColor;
  ctx.font = "11px sans-serif";
  ctx.fillText(max.toFixed(1), 4, pad.t + 6);
  ctx.fillText(min.toFixed(1), 4, pad.t + ch);

  ctx.beginPath();
  const offset = MAX_POINTS - data.length;
  data.forEach((v, i) => {
    const x = pad.l + ((i + offset) / (MAX_POINTS - 1)) * cw;
    const y = pad.t + ((max - v) / (max - min)) * ch;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  });
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawCharts() {
  if (chartDirty) {
    chartDirty = false;
    if (currentView === "overview") drawLine($("motionChart"), accHistory, "--chart-acc", 0, 14);
    if (currentView === "analytics") {
      drawLine($("accChart"), accHistory, "--chart-acc", 0, 14);
      drawLine($("gyroChart"), gyroHistory, "--chart-gyro", 0, 50);
    }
  }
  requestAnimationFrame(drawCharts);
}

function pushPoints(points) {
  for (const [acc, gyro] of points) {
    accHistory.push(acc);
    gyroHistory.push(gyro);
  }
  if (accHistory.length > MAX_POINTS) accHistory.splice(0, accHistory.length - MAX_POINTS);
  if (gyroHistory.length > MAX_POINTS) gyroHistory.splice(0, gyroHistory.length - MAX_POINTS);
  if (points.length) chartDirty = true;
}

/* ---------------- SAFE API HELPERS (UX-13, SYS-08) ---------------- */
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

/* ---------------- HISTORY VIEW ---------------- */
async function loadHistory() {
  const msgEl = $("historyStateMsg");
  msgEl.className = "state-banner";
  msgEl.textContent = t("loadingHistory");
  msgEl.hidden = false;
  try {
    const d = await apiJson("/api/history");
    const du = d.summary.durations || {};
    $("hSitting").textContent = fmtTime(du.SITTING);
    $("hStanding").textContent = fmtTime(du.STANDING);
    $("hWalking").textContent = fmtTime(du.WALKING);
    $("hNotWorn").textContent = fmtTime(du.NOT_WORN);
    $("hBreaks").textContent = `${d.summary.breaks || 0}`;
    $("hAlerts").textContent = `${d.summary.alerts || 0} alerts · max L${d.summary.max_alert || 0}`;

    if (!d.events || d.events.length === 0) {
      $("historyBody").innerHTML = "";
      msgEl.textContent = t("emptyHistory");
      msgEl.hidden = false;
      return;
    }
    msgEl.hidden = true;
    $("historyBody").innerHTML = d.events
      .map(
        (e) =>
          `<tr><td>${esc((e.timestamp || "").replace("T", " "))}</td><td>${esc(e.event)}</td><td>${esc(e.detail)}</td><td>${esc(e.activity)}</td><td>${fmtTime(e.sitting_seconds)}</td><td>${esc(e.steps_total)}</td><td>${esc(e.alert_level)}</td></tr>`
      )
      .join("");
  } catch (err) {
    msgEl.className = "state-banner error";
    msgEl.textContent = `Error loading history: ${err.message}`;
    msgEl.hidden = false;
  }
}

/* ---------------- DATASET & ML LAB (UX-03, SYS-03 FIXED) ---------------- */
function renderModelDiagnostics(diag) {
  const metaEl = $("mlDiagMeta");
  const cmHost = $("mlConfusionGrid");
  const fiHost = $("mlFeatureBars");
  if (!metaEl || !cmHost || !fiHost) return;

  if (!diag || !diag.available) {
    metaEl.textContent = diag?.error || (currentLang === "vi" ? "Chưa có dữ liệu chẩn đoán mô hình." : "No model diagnostics available yet.");
    cmHost.innerHTML = "";
    fiHost.innerHTML = "";
    return;
  }

  const accTxt = diag.accuracy != null ? `${(diag.accuracy * 100).toFixed(1)}%` : "--";
  const f1Txt = diag.macro_f1 != null ? diag.macro_f1.toFixed(3) : "--";
  const rowsTxt = diag.n_rows != null ? `${diag.n_rows}` : "--";
  const sessTxt = diag.n_sessions != null ? `${diag.n_sessions}` : "--";
  metaEl.innerHTML = currentLang === "vi"
    ? `<span>Độ chính xác: <b>${esc(accTxt)}</b></span> · <span>Macro F1: <b>${esc(f1Txt)}</b></span> · <span><b>${esc(rowsTxt)}</b> cửa sổ / <b>${esc(sessTxt)}</b> phiên</span>`
    : `<span>Accuracy: <b>${esc(accTxt)}</b></span> · <span>Macro F1: <b>${esc(f1Txt)}</b></span> · <span><b>${esc(rowsTxt)}</b> windows / <b>${esc(sessTxt)}</b> sessions</span>`;

  const classes = Array.isArray(diag.classes) ? diag.classes : [];
  const matrix = Array.isArray(diag.confusion_matrix) ? diag.confusion_matrix : [];
  const shortMap = { NOT_WORN: "OFF", SITTING: "SIT", STANDING: "STD", WALKING: "WLK" };

  if (classes.length > 0 && matrix.length === classes.length) {
    let html = `<table class="cm-table"><thead><tr><th></th>${classes.map((c) => `<th>${esc(shortMap[c] || c)}</th>`).join("")}</tr></thead><tbody>`;
    classes.forEach((rowCls, rIdx) => {
      const row = matrix[rIdx] || [];
      html += `<tr><th>${esc(shortMap[rowCls] || rowCls)}</th>`;
      row.forEach((val, cIdx) => {
        const cls = val === 0 ? "cm-zero" : (rIdx === cIdx ? "cm-diag" : "cm-err");
        html += `<td class="${cls}" title="True ${esc(rowCls)} -> Pred ${esc(classes[cIdx])}: ${esc(val)}">${esc(val)}</td>`;
      });
      html += `</tr>`;
    });
    html += `</tbody></table>`;
    cmHost.innerHTML = html;
  } else {
    cmHost.innerHTML = `<p class="tiny muted">${esc(diag.note || "Collect >=2 sessions/class for matrix.")}</p>`;
  }

  const feats = Array.isArray(diag.top_features) ? diag.top_features : [];
  if (feats.length > 0) {
    const maxImp = Math.max(...feats.map((f) => f.importance || 0), 0.01);
    fiHost.innerHTML = feats.map((f) => {
      const pct = Math.min(100, ((f.importance || 0) / maxImp) * 100);
      return `<div class="fi-row"><span title="${esc(f.name)}">${esc(f.name)}</span><div class="fi-track"><div class="fi-fill" style="width:${pct.toFixed(1)}%"></div></div><b>${(f.importance * 100).toFixed(1)}%</b></div>`;
    }).join("");
  } else {
    fiHost.innerHTML = `<p class="tiny muted">${currentLang === "vi" ? "Chưa có trọng số đặc trưng." : "Train model to inspect feature weights."}</p>`;
  }

  const perClassHost = $("mlPerClassStrip");
  if (perClassHost) {
    const pc = diag.per_class || {};
    const order = ["NOT_WORN", "SITTING", "STANDING", "WALKING"].filter((k) => pc[k]);
    if (order.length > 0) {
      perClassHost.innerHTML = order.map((cls) => {
        const m = pc[cls];
        return `<div class="per-class-chip" style="border-color:${COLORS[cls] || "var(--border)"}">
          <div class="pc-head"><b>${esc(cls)}</b><span>n=${esc(m.support)}</span></div>
          <div class="pc-vals">F1 <b>${(m.f1 * 100).toFixed(0)}%</b> · P ${(m.precision * 100).toFixed(0)}% · R ${(m.recall * 100).toFixed(0)}%</div>
        </div>`;
      }).join("");
    } else {
      perClassHost.innerHTML = "";
    }
  }
}

async function loadModelDiagnostics() {
  try {
    const res = await apiJson("/api/model/diagnostics");
    renderModelDiagnostics(res.diagnostics);
  } catch (err) {
    if ($("mlDiagMeta")) $("mlDiagMeta").textContent = err.message;
  }
}

async function loadDataset() {
  loadModelDiagnostics();
  const msgEl = $("datasetStateMsg");
  msgEl.className = "state-banner";
  msgEl.textContent = t("loadingDataset");
  msgEl.hidden = false;
  try {
    const d = await apiJson("/api/dataset");
    const totalRows = Number(d.rows ?? 0);
    $("dsTotal").textContent = `${totalRows} rows`;
    $("dsCounts").innerHTML = ["STANDING", "SITTING", "WALKING", "NOT_WORN"]
      .map((k) => `<span class="chip" style="border-color:${COLORS[k]}">${k}: <b>${(d.counts && d.counts[k]) || 0}</b></span>`)
      .join("");

    if (!d.sessions || d.sessions.length === 0) {
      $("sessionBody").innerHTML = "";
      msgEl.textContent = t("emptyDataset");
      msgEl.hidden = false;
      return;
    }
    msgEl.hidden = true;
    $("sessionBody").innerHTML = d.sessions
      .map(
        (s) => {
          const shortTime = String(s.start || "").replace("T", " ").slice(5, 16);
          return `<tr><td class="session-id-cell" title="#${esc(s.session_id)}">#${esc(s.session_id)}</td><td style="color:${COLORS[s.label] || "var(--text)"};font-weight:700">${esc(s.label)}</td><td>${esc(s.rows)}</td><td title="${esc(s.start)}">${esc(shortTime || s.start)}</td><td><button type="button" class="button button-danger small" data-delete-session="${esc(s.session_id)}">${esc(t("deleteBtn"))}</button></td></tr>`;
        }
      )
      .join("");
  } catch (err) {
    msgEl.className = "state-banner error";
    msgEl.textContent = `Error loading dataset: ${err.message}`;
    msgEl.hidden = false;
  }
}

$("sessionBody").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-session]");
  if (!btn) return;
  const id = btn.getAttribute("data-delete-session");
  if (!id || !confirm(t("confirmDeleteSession")(id))) return;
  try {
    await post(`/api/dataset/session/${encodeURIComponent(id)}/delete`);
    toast(`Deleted session #${id}`);
    loadDataset();
  } catch (err) {
    toast(err.message);
  }
});

async function doTrain() {
  const btns = [$("trainBtn"), $("trainBtn2")];
  btns.forEach((b) => {
    b.disabled = true;
    b.textContent = currentLang === "vi" ? "Đang huấn luyện..." : "Training...";
  });
  try {
    const r = await post("/api/train");
    $("trainOutput").textContent = r.output || "Trained.";
    toast(currentLang === "vi" ? "Huấn luyện xong. Đã nạp mô hình ML." : "Training complete. ML model loaded.");
  } catch (e) {
    $("trainOutput").textContent = "ERROR: " + e.message;
    toast(e.message);
  } finally {
    $("trainBtn").textContent = t("trainBtn");
    $("trainBtn2").textContent = t("trainShortBtn");
    btns.forEach((b) => {
      b.disabled = false;
    });
    loadModelDiagnostics();
    if (currentView === "dataset") loadDataset();
  }
}

/* ---------------- DEMO STUDIO ACTIONS ---------------- */
async function toggleDemoMode() {
  const isDemo = !!(latestState && latestState.demo_mode);
  try {
    if (isDemo) {
      await post("/api/demo/stop");
      toast(currentLang === "vi" ? "Đã tắt Mô phỏng Demo." : "Demo Simulator stopped.");
    } else {
      const res = await post("/api/demo/start", { posture: "SITTING" });
      if (res.state) render(res.state);
      toast(currentLang === "vi" ? "Đã bật Mô phỏng Demo 50 Hz." : "50 Hz Demo Simulator started.");
    }
  } catch (e) {
    toast(e.message);
  }
}

async function sendDemoAction(payload) {
  try {
    const res = await post("/api/demo/action", payload);
    if (res.state) render(res.state);
  } catch (e) {
    toast(e.message);
  }
}

$("demoToggleBtn").addEventListener("click", toggleDemoMode);
$("demoShowcasePresetBtn")?.addEventListener("click", async () => {
  try {
    await post("/api/settings", { profile: "showcase_demo" });
    toast(currentLang === "vi"
      ? "Đã bật mốc trình diễn nhanh: 10s / 15s / 20s!"
      : "Showcase preset applied: 10s / 15s / 20s!");
  } catch (e) {
    toast(e.message);
  }
});
$("bannerStartDemoBtn").addEventListener("click", toggleDemoMode);
$("bannerGoLabBtn").addEventListener("click", () => { location.hash = "dataset"; });

document.querySelectorAll("[data-demo-posture]").forEach((btn) => {
  btn.addEventListener("click", () => sendDemoAction({ set_posture: btn.dataset.demoPosture }));
});
$("demoAdv10Btn").addEventListener("click", () => sendDemoAction({ advance_seconds: 10 }));
$("demoJumpL1Btn").addEventListener("click", () => sendDemoAction({ jump_level: 1 }));
$("demoJumpL2Btn").addEventListener("click", () => sendDemoAction({ jump_level: 2 }));
$("demoJumpL3Btn").addEventListener("click", () => sendDemoAction({ jump_level: 3 }));
$("demoAddStepBtn").addEventListener("click", () => sendDemoAction({ add_steps: 1 }));

/* ---------------- POLICY ACTIONS: DISCIPLINED SNOOZE & ADMIN RESET ---------------- */
async function doSnooze() {
  try {
    const r = await post("/api/snooze");
    dismissedAlertCycle = false;
    const left = r.snooze_remaining_count ?? 0;
    const maxC = r.snooze_max ?? 0;
    toast(currentLang === "vi"
      ? `Đã hoãn nhắc ${Math.round((r.snooze_seconds || 300) / 60)} phút (còn ${left}/${maxC} lượt).`
      : `Snoozed for ${Math.round((r.snooze_seconds || 300) / 60)} min (${left}/${maxC} left).`);
  } catch (e) {
    toast(e.message);
  }
}

async function doManualReset(extraBody = {}) {
  const res = await post("/api/reset", { reason: "manual_reset", ...extraBody });
  dismissedAlertCycle = false;
  toast(res.message || (currentLang === "vi" ? "Đã đặt lại đồng hồ ngồi." : "Sitting timer reset."));
}

function handleResetRequest() {
  const pinRequired = !!(latestState && latestState.settings && latestState.settings.admin_pin_enabled);
  if (pinRequired) {
    openAdminModal();
  } else {
    doManualReset().catch((e) => {
      if (e.status === 401) openAdminModal();
      else toast(e.message);
    });
  }
}

$("quickSnoozeBtn")?.addEventListener("click", doSnooze);
$("bannerSnoozeBtn")?.addEventListener("click", doSnooze);
$("resetBtn")?.addEventListener("click", handleResetRequest);

/* ---------------- SERVER-VERIFIED ADMIN PIN MODAL ---------------- */
function openAdminModal() {
  $("adminPinInput").value = "";
  $("adminPinError").textContent = "";
  $("adminModal").classList.add("show");
  openDialog($("adminModal"), $("adminPinInput"));
}

function closeAdminModal() {
  $("adminModal").classList.remove("show");
  closeDialog($("adminModal"));
}

$("closeAdminBtn").addEventListener("click", closeAdminModal);
$("confirmAdminBtn").addEventListener("click", async () => {
  const pin = $("adminPinInput").value.trim();
  if (!pin) {
    $("adminPinError").textContent = currentLang === "vi" ? "Vui lòng nhập mã PIN." : "Please enter your PIN.";
    $("adminPinInput").focus();
    return;
  }
  try {
    await doManualReset({ pin });
    closeAdminModal();
  } catch (e) {
    $("adminPinError").textContent = e.message;
    $("adminPinInput").value = "";
    $("adminPinInput").focus();
  }
});
$("adminPinInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    $("confirmAdminBtn").click();
  }
});

/* ---------------- FULLSCREEN & SOUND MUTE BUTTONS ---------------- */
$("lockoutFullscreenBtn").addEventListener("click", () => {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else if (document.fullscreenElement && document.exitFullscreen) {
    document.exitFullscreen().catch(() => {});
  }
});

$("lockoutMuteBtn").addEventListener("click", () => {
  const lvl = latestState?.alert_level || 0;
  const pausedByRecovery = !!(latestState?.recovery_active || latestState?.activity === "STANDING" || latestState?.activity === "WALKING");
  if (lvl >= 3 && !pausedByRecovery) {
    toast(currentLang === "vi" ? "Không thể tắt còi khi đang ngồi ở Mức 3 — hãy đứng dậy vận động!" : "Cannot mute while seated at Level 3 — stand up to auto-mute!");
    return;
  }
  const ctx = getAudioContext();
  if (ctx && ctx.state === "running" && sirenMuted) {
    sirenMuted = false;
  } else if (ctx && ctx.state !== "running") {
    sirenMuted = false;
  } else {
    sirenMuted = !sirenMuted;
  }
  updateMuteButtonText();
  if (sirenMuted) {
    stopAlertAudio();
  } else if (isLockoutActive && !latestState?.recovery_active) {
    const st = latestState?.settings || {};
    startAlertAudio(st.enforcement || "gentle_modal", true);
  }
});

/* ---------------- SETTINGS & TRANSPORT FORMS ---------------- */
let cachedProfiles = null;

async function loadSettingsIntoForm() {
  try {
    const d = await apiJson("/api/settings");
    cachedProfiles = d.profiles;
    const st = d.settings;
    $("setProfile").value = st.profile;
    $("setLvl1").value = st.lvl1_sec;
    $("setLvl2").value = st.lvl2_sec;
    $("setLvl3").value = st.lvl3_sec;
    $("setEnforcement").value = st.enforcement;
    $("setMaxSnoozes").value = st.max_snoozes ?? 2;
    $("setSnoozeMin").value = st.snooze_minutes;
    $("setLvl1BreakSec").value = st.lvl1_break_sec ?? 60;
    $("setLvl2BreakSec").value = st.lvl2_break_sec ?? 90;
    $("setLvl2BreakSteps").value = st.lvl2_break_steps ?? 10;
    $("setLvl3BreakSec").value = st.lvl3_break_sec ?? 120;
    $("setLvl3BreakSteps").value = st.lvl3_break_steps ?? 20;
    $("setPauseNotWorn").checked = !!st.pause_on_not_worn;
    $("setSoundEnabled").checked = !!st.sound_enabled;
    $("setHwSync").checked = !!st.hardware_alert_sync;
    $("setRuleFallback").checked = !!st.rule_fallback_enabled;
    $("setAdminPinEnabled").checked = !!st.admin_pin_enabled;
    $("setAdminPinValue").value = "";

    if (latestState) {
      $("txKind").value = latestState.transport_kind || "serial";
      $("txSerialPort").value = latestState.serial_port || "COM3";
      $("txUdpPort").value = latestState.udp_port || 5005;
    }
  } catch (e) {
    toast(e.message);
  }
}

$("setProfile").addEventListener("change", () => {
  const p = $("setProfile").value;
  if (cachedProfiles && cachedProfiles[p] && p !== "custom") {
    const prof = cachedProfiles[p];
    $("setLvl1").value = prof.lvl1_sec;
    $("setLvl2").value = prof.lvl2_sec;
    $("setLvl3").value = prof.lvl3_sec;
    $("setEnforcement").value = prof.enforcement;
    $("setMaxSnoozes").value = prof.max_snoozes ?? 2;
    $("setSnoozeMin").value = prof.snooze_minutes;
    $("setLvl1BreakSec").value = prof.lvl1_break_sec ?? 60;
    $("setLvl2BreakSec").value = prof.lvl2_break_sec ?? 90;
    $("setLvl2BreakSteps").value = prof.lvl2_break_steps ?? 10;
    $("setLvl3BreakSec").value = prof.lvl3_break_sec ?? 120;
    $("setLvl3BreakSteps").value = prof.lvl3_break_steps ?? 20;
    $("setPauseNotWorn").checked = !!prof.pause_on_not_worn;
    $("setSoundEnabled").checked = !!prof.sound_enabled;
    $("setHwSync").checked = !!prof.hardware_alert_sync;
  }
});

[
  "setLvl1", "setLvl2", "setLvl3", "setEnforcement",
  "setMaxSnoozes", "setSnoozeMin",
  "setLvl1BreakSec", "setLvl2BreakSec", "setLvl2BreakSteps",
  "setLvl3BreakSec", "setLvl3BreakSteps",
].forEach((id) => {
  $(id)?.addEventListener("input", () => { $("setProfile").value = "custom"; });
});

$("quickProfileSelect").addEventListener("change", async () => {
  try {
    const profile = $("quickProfileSelect").value;
    await post("/api/settings", { profile });
    toast(currentLang === "vi" ? `Đã chuyển hồ sơ: ${profile}` : `Switched profile to ${profile}`);
  } catch (e) {
    toast(e.message);
  }
});

$("settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const payload = {
      profile: $("setProfile").value,
      lvl1_sec: Number($("setLvl1").value),
      lvl2_sec: Number($("setLvl2").value),
      lvl3_sec: Number($("setLvl3").value),
      enforcement: $("setEnforcement").value,
      max_snoozes: Number($("setMaxSnoozes").value),
      snooze_minutes: Number($("setSnoozeMin").value),
      lvl1_break_sec: Number($("setLvl1BreakSec").value),
      lvl2_break_sec: Number($("setLvl2BreakSec").value),
      lvl2_break_steps: Number($("setLvl2BreakSteps").value),
      lvl3_break_sec: Number($("setLvl3BreakSec").value),
      lvl3_break_steps: Number($("setLvl3BreakSteps").value),
      pause_on_not_worn: $("setPauseNotWorn").checked,
      sound_enabled: $("setSoundEnabled").checked,
      hardware_alert_sync: $("setHwSync").checked,
      rule_fallback_enabled: $("setRuleFallback").checked,
    };
    await post("/api/settings", payload);
    toast(currentLang === "vi" ? "Đã lưu cài đặt chính sách." : "Policy settings saved.");
  } catch (err) {
    toast(err.message);
  }
});

$("testAudioAlarmBtn")?.addEventListener("click", async () => {
  try {
    const res = await post("/api/audio/test");
    if (!res.server_audio_played) {
      playSirenPulse();
    }
    toast(currentLang === "vi"
      ? "Đang tự bật loa laptop 100% để hú còi test (sẽ tự hạ về âm lượng cũ sau 3 giây)."
      : "Unmuted to 100% for alarm test and restoring volume.");
  } catch (e) {
    playSirenPulse();
    toast(currentLang === "vi" ? "Đang phát thử còi báo động web." : "Testing web alarm siren.");
  }
});

$("adminSecurityForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const payload = { admin_pin_enabled: $("setAdminPinEnabled").checked };
    const newPin = $("setAdminPinValue").value.trim();
    if (newPin) payload.admin_pin = newPin;
    await post("/api/settings", payload);
    $("setAdminPinValue").value = "";
    toast(currentLang === "vi" ? "Đã cập nhật bảo mật PIN." : "PIN security updated.");
  } catch (err) {
    toast(err.message);
  }
});

$("adminLogoutBtn")?.addEventListener("click", async () => {
  try {
    await post("/api/admin/logout");
  } catch (_) {}
  window.location.reload();
});

$("adminPasswordForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const current_password = $("curAdminPassword").value.trim();
    const new_password = $("newAdminPassword").value.trim();
    await post("/api/admin/password", { current_password, new_password });
    $("curAdminPassword").value = "";
    $("newAdminPassword").value = "";
    toast(currentLang === "vi" ? "Đã đổi mật khẩu đăng nhập Admin thành công." : "Admin login password updated.");
  } catch (err) {
    toast(err.message);
  }
});

$("scanPortsBtn").addEventListener("click", async () => {
  try {
    const d = await apiJson("/api/ports");
    const sel = $("txPortList");
    sel.innerHTML = `<option value="">-- ${d.ports.length} port(s) found --</option>` +
      d.ports.map((p) => `<option value="${esc(p.device)}">${esc(p.device)} (${esc(p.description)})</option>`).join("");
    if (d.ports.length) {
      $("txSerialPort").value = d.ports[0].device;
    }
    toast(`Found ${d.ports.length} serial port(s).`);
  } catch (e) {
    toast(e.message);
  }
});

$("txPortList").addEventListener("change", () => {
  if ($("txPortList").value) $("txSerialPort").value = $("txPortList").value;
});

$("transportForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await post("/api/transport", {
      kind: $("txKind").value,
      port: $("txSerialPort").value.trim() || "COM3",
      udp_port: Number($("txUdpPort").value) || 5005,
    });
    toast(currentLang === "vi" ? "Đã chuyển nguồn kết nối." : "Telemetry transport switched.");
  } catch (err) {
    toast(err.message);
  }
});

/* ---------------- ML LAB ACTIONS ---------------- */
document.querySelectorAll("[data-label]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const label = btn.dataset.label;
    try {
      const r = await post(`/api/collect/start/${label}`);
      toast(`Recording ${label} · session ${r.session_id}`);
    } catch (e) {
      toast(e.message);
    }
  });
});

$("stopCollection").addEventListener("click", async () => {
  try {
    await post("/api/collect/stop");
    toast(currentLang === "vi" ? "Đã dừng thu thập dữ liệu." : "Data collection stopped.");
  } catch (e) {
    toast(e.message);
  }
});

$("calibrateBtn").addEventListener("click", async () => {
  try {
    await post("/api/calibrate");
    toast(currentLang === "vi" ? "Đang hiệu chuẩn: đứng yên 2 giây..." : "Calibrating: stand still for 2 seconds...");
  } catch (e) {
    toast(e.message);
  }
});

$("trainBtn").addEventListener("click", doTrain);
$("trainBtn2").addEventListener("click", doTrain);
$("refreshHistory").addEventListener("click", loadHistory);
$("exportHistoryBtn")?.addEventListener("click", () => {
  window.location.href = "/api/history/export";
});
$("bannerChangePwdBtn")?.addEventListener("click", () => {
  location.hash = "settings";
  setTimeout(() => $("curAdminPassword")?.focus(), 120);
});
$("bannerDismissPwdBtn")?.addEventListener("click", () => {
  defaultPwdDismissed = true;
  $("defaultPwdBanner")?.classList.remove("show");
});
$("clearDataset").addEventListener("click", async () => {
  if (!confirm(t("confirmClearDataset"))) return;
  try {
    await post("/api/dataset/clear");
    toast(currentLang === "vi" ? "Đã xóa dữ liệu (đã giữ bản sao lưu)." : "Dataset cleared.");
    loadDataset();
  } catch (e) {
    toast(e.message);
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
    if (s.points) pushPoints(s.points);
    render(s);
  };
  ws.onclose = () => {
    serverOnline = false;
    setConnectionStatus(null);
    setTimeout(connectWs, 1800);
  };
  ws.onerror = () => ws.close();
}

$("clock").textContent = new Date().toLocaleTimeString();
setInterval(() => {
  $("clock").textContent = new Date().toLocaleTimeString();
}, 500);
window.addEventListener("resize", () => { chartDirty = true; });

applyTheme(currentTheme);
applyLanguage(currentLang);
showView(location.hash.slice(1) || "overview");
connectWs();
apiJson("/api/state").then((s) => { serverOnline = true; render(s); }).catch(() => { serverOnline = false; setConnectionStatus(null); });
chartDirty = true;
requestAnimationFrame(drawCharts);
