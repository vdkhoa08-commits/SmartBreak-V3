/* SmartBreak V3 Authentication Controller (WCAG 2.2 AA + VI/EN + Light/Dark) */

const $ = (id) => document.getElementById(id);

const I18N = {
  vi: {
    pageTitleLogin: "Đăng nhập tài khoản: SmartBreak",
    pageTitleRegister: "Tạo tài khoản mới: SmartBreak",
    skipToForm: "Chuyển tới biểu mẫu đăng nhập",
    brandTagline: "Trợ lý Tư thế & Nghỉ ngơi",
    brandHeadline: "Chăm sóc cột sống từ từng nhịp nghỉ đúng lúc.",
    brandLead: "Đăng nhập tài khoản cá nhân để lưu riêng ngưỡng nhắc nhở, chế độ làm việc và cấu hình giao diện theo thói quen của bạn.",
    rhythmTitle: "Nhịp nghỉ công thái học",
    rhythmDesc: "Tự động theo dõi thời gian ngồi liên tục và đếm bước giải lao qua cảm biến đeo ESP32.",
    pillar1: "Mỗi tài khoản lưu riêng ngưỡng nhắc Mức 1, Mức 2, Mức 3 và số bước mục tiêu.",
    pillar2: "Nhận diện tư thế Ngồi, Đứng, Đi bộ và Tháo thiết bị trực tiếp trên máy cục bộ.",
    pillar3: "Tài khoản cá nhân tách biệt hoàn toàn với Cổng Quản trị kỹ thuật.",
    brandFooterNote: "SmartBreak V3 · Lưu trữ cục bộ",
    adminPortalLink: "Cổng Quản trị",
    themeLight: "Sáng",
    themeDark: "Tối",
    loginTitle: "Chào mừng trở lại",
    loginSubtitle: "Đăng nhập vào không gian theo dõi tư thế cá nhân của bạn.",
    registerTitle: "Tạo tài khoản cá nhân",
    registerSubtitle: "Lưu riêng chế độ làm việc, ngưỡng nhắc nhở và cài đặt âm thanh của bạn.",
    tabLogin: "Đăng nhập",
    tabRegister: "Tạo tài khoản",
    errorSummaryTitle: "Vui lòng kiểm tra lại thông tin",
    loginIdentLabel: "Tên đăng nhập hoặc Email",
    loginIdentPlaceholder: "vd: khoavu hoặc ten@email.com",
    passwordLabel: "Mật khẩu",
    passwordPlaceholder: "Nhập mật khẩu của bạn",
    regPasswordPlaceholder: "Tối thiểu 6 ký tự",
    confirmPwLabel: "Xác nhận mật khẩu",
    confirmPwPlaceholder: "Nhập lại mật khẩu",
    rememberLabel: "Ghi nhớ đăng nhập (30 ngày)",
    loginCta: "Đăng nhập vào SmartBreak",
    loginBusy: "Đang đăng nhập...",
    displayNameLabel: "Họ và tên hiển thị",
    displayNamePlaceholder: "vd: Vũ Đăng Khoa",
    usernameLabel: "Tên đăng nhập",
    usernamePlaceholder: "vd: khoavu",
    usernameHint: "3 đến 32 ký tự: chữ cái, số, dấu chấm, gạch dưới hoặc gạch ngang.",
    emailLabel: "Email",
    emailPlaceholder: "vd: ten@email.com",
    optionalTag: "Không bắt buộc",
    registerCta: "Tạo tài khoản & Bắt đầu",
    registerBusy: "Đang tạo tài khoản...",
    orDivider: "hoặc",
    guestBtn: "Tiếp tục với chế độ Khách",
    guestBusy: "Đang mở chế độ Khách...",
    pwHintDefault: "Mật khẩu tối thiểu 6 ký tự.",
    pwWeak: "Độ mạnh: Yếu (nên thêm chữ hoa, số hoặc ký tự đặc biệt)",
    pwFair: "Độ mạnh: Trung bình (có thể dùng được)",
    pwStrong: "Độ mạnh: Mạnh",
    showPw: "Hiện mật khẩu",
    hidePw: "Ẩn mật khẩu",
    pauseMotion: "Tạm dừng hiệu ứng chuyển động",
    resumeMotion: "Tiếp tục hiệu ứng chuyển động",
    errIdentRequired: "Vui lòng nhập tên đăng nhập hoặc email.",
    errPwRequired: "Vui lòng nhập mật khẩu.",
    errDisplayName: "Họ tên hiển thị phải từ 2 đến 50 ký tự.",
    errUsername: "Tên đăng nhập gồm 3 đến 32 ký tự (chữ cái, số, ., _, -).",
    errEmail: "Định dạng email không hợp lệ.",
    errPwMin: "Mật khẩu phải từ 6 đến 72 ký tự.",
    errPwMismatch: "Mật khẩu xác nhận không khớp.",
    errNetwork: "Không thể kết nối tới máy chủ SmartBreak.",
  },
  en: {
    pageTitleLogin: "Sign In: SmartBreak",
    pageTitleRegister: "Create Account: SmartBreak",
    skipToForm: "Skip to sign-in form",
    brandTagline: "Posture & Break Companion",
    brandHeadline: "Protect your spine with well-timed breaks.",
    brandLead: "Sign in to your personal account to save your own reminder thresholds, work profile, and theme preferences.",
    rhythmTitle: "Ergonomic break rhythm",
    rhythmDesc: "Tracks continuous sitting time and recovery steps automatically from your wearable ESP32 sensor.",
    pillar1: "Each account keeps its own Level 1, Level 2, Level 3 thresholds and step goal.",
    pillar2: "Classifies Sitting, Standing, Walking, and Not Worn locally on your machine.",
    pillar3: "Personal workspace is cleanly separated from Admin engineering controls.",
    brandFooterNote: "SmartBreak V3 · Local Storage",
    adminPortalLink: "Admin Portal",
    themeLight: "Light",
    themeDark: "Dark",
    loginTitle: "Welcome back",
    loginSubtitle: "Sign in to your personal posture monitoring workspace.",
    registerTitle: "Create personal account",
    registerSubtitle: "Save your work profile, reminder thresholds, and sound preferences.",
    tabLogin: "Sign In",
    tabRegister: "Create Account",
    errorSummaryTitle: "Please review the highlighted fields",
    loginIdentLabel: "Username or Email",
    loginIdentPlaceholder: "e.g. alex or name@email.com",
    passwordLabel: "Password",
    passwordPlaceholder: "Enter your password",
    regPasswordPlaceholder: "At least 6 characters",
    confirmPwLabel: "Confirm Password",
    confirmPwPlaceholder: "Re-enter your password",
    rememberLabel: "Keep me signed in (30 days)",
    loginCta: "Sign in to SmartBreak",
    loginBusy: "Signing in...",
    displayNameLabel: "Display Name",
    displayNamePlaceholder: "e.g. Alex Nguyen",
    usernameLabel: "Username",
    usernamePlaceholder: "e.g. alex.nguyen",
    usernameHint: "3 to 32 characters: letters, numbers, dot, underscore, or hyphen.",
    emailLabel: "Email",
    emailPlaceholder: "e.g. name@email.com",
    optionalTag: "Optional",
    registerCta: "Create Account & Continue",
    registerBusy: "Creating account...",
    orDivider: "or",
    guestBtn: "Continue as Guest",
    guestBusy: "Opening Guest workspace...",
    pwHintDefault: "Password must be at least 6 characters.",
    pwWeak: "Strength: Weak (add uppercase, digits, or symbols)",
    pwFair: "Strength: Fair",
    pwStrong: "Strength: Strong",
    showPw: "Show password",
    hidePw: "Hide password",
    pauseMotion: "Pause ambient motion",
    resumeMotion: "Resume ambient motion",
    errIdentRequired: "Enter your username or email.",
    errPwRequired: "Enter your password.",
    errDisplayName: "Display name must be 2 to 50 characters.",
    errUsername: "Username must be 3 to 32 characters (letters, digits, ., _, -).",
    errEmail: "Enter a valid email address.",
    errPwMin: "Password must be 6 to 72 characters.",
    errPwMismatch: "Confirmation password does not match.",
    errNetwork: "Cannot connect to the SmartBreak server.",
  },
};

let currentLang = localStorage.getItem("sb_user_lang") === "en" ? "en" : "vi";
let currentTheme = localStorage.getItem("sb_user_theme") === "dark" ? "dark" : "light";
let activeTab = "login";

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function t(key) {
  return (I18N[currentLang] && I18N[currentLang][key]) || I18N.vi[key] || key;
}

function applyTheme(theme) {
  currentTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", currentTheme);
  localStorage.setItem("sb_user_theme", currentTheme);
  const label = $("themeToggleText");
  if (label) label.textContent = currentTheme === "dark" ? t("themeDark") : t("themeLight");
}

function applyLanguage(lang) {
  currentLang = lang === "en" ? "en" : "vi";
  document.documentElement.lang = currentLang;
  localStorage.setItem("sb_user_lang", currentLang);
  $("langToggle").textContent = currentLang.toUpperCase();

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (I18N[currentLang][key]) el.textContent = I18N[currentLang][key];
  });

  $("loginIdentifier").placeholder = t("loginIdentPlaceholder");
  $("loginPassword").placeholder = t("passwordPlaceholder");
  $("regDisplayName").placeholder = t("displayNamePlaceholder");
  $("regUsername").placeholder = t("usernamePlaceholder");
  $("regEmail").placeholder = t("emailPlaceholder");
  $("regPassword").placeholder = t("regPasswordPlaceholder");
  $("regConfirmPassword").placeholder = t("confirmPwPlaceholder");

  applyTheme(currentTheme);
  updateHeaderCopy();
  updatePasswordStrength();
  updateMotionButtonLabel();
  clearAllErrors();
  document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
    const shown = btn.getAttribute("aria-pressed") === "true";
    btn.setAttribute("aria-label", shown ? t("hidePw") : t("showPw"));
  });
}

function updateHeaderCopy() {
  if (activeTab === "register") {
    $("authHeading").textContent = t("registerTitle");
    $("authSubtitle").textContent = t("registerSubtitle");
    document.title = t("pageTitleRegister");
  } else {
    $("authHeading").textContent = t("loginTitle");
    $("authSubtitle").textContent = t("loginSubtitle");
    document.title = t("pageTitleLogin");
  }
}

/* ---------------- ERROR SUMMARY & INLINE VALIDATION ---------------- */
function setFieldError(inputId, errorId, message) {
  const input = $(inputId);
  const errEl = $(errorId);
  if (!input || !errEl) return;
  if (message) {
    input.setAttribute("aria-invalid", "true");
    errEl.textContent = message;
    errEl.hidden = false;
  } else {
    input.removeAttribute("aria-invalid");
    errEl.textContent = "";
    errEl.hidden = true;
  }
}

function clearAllErrors() {
  $("errorSummary").hidden = true;
  $("errorSummaryList").innerHTML = "";
  [
    ["loginIdentifier", "loginIdentifierError"],
    ["loginPassword", "loginPasswordError"],
    ["regDisplayName", "regDisplayNameError"],
    ["regUsername", "regUsernameError"],
    ["regEmail", "regEmailError"],
    ["regPassword", "regPasswordError"],
    ["regConfirmPassword", "regConfirmPasswordError"],
  ].forEach(([inp, err]) => setFieldError(inp, err, ""));
}

function showErrorSummary(items, focusSummary = true) {
  const box = $("errorSummary");
  const list = $("errorSummaryList");
  list.innerHTML = "";
  if (!items || !items.length) {
    box.hidden = true;
    return;
  }
  items.forEach(({ fieldId, message }) => {
    const li = document.createElement("li");
    if (fieldId && $(fieldId)) {
      const a = document.createElement("a");
      a.href = `#${fieldId}`;
      a.textContent = message;
      a.addEventListener("click", (e) => {
        e.preventDefault();
        $(fieldId).focus();
      });
      li.appendChild(a);
    } else {
      li.textContent = message;
    }
    list.appendChild(li);
  });
  box.hidden = false;
  if (focusSummary) {
    box.focus();
  }
}

/* ---------------- TAB SWITCHING ---------------- */
function setActiveTab(tabName, moveFocus = false) {
  activeTab = tabName === "register" ? "register" : "login";
  const isReg = activeTab === "register";

  $("tabLogin").setAttribute("aria-selected", String(!isReg));
  $("tabLogin").tabIndex = isReg ? -1 : 0;
  $("tabRegister").setAttribute("aria-selected", String(isReg));
  $("tabRegister").tabIndex = isReg ? 0 : -1;

  $("panelLogin").hidden = isReg;
  $("panelRegister").hidden = !isReg;

  clearAllErrors();
  updateHeaderCopy();

  if (moveFocus) {
    (isReg ? $("regDisplayName") : $("loginIdentifier")).focus();
  }
}

$("tabLogin").addEventListener("click", () => setActiveTab("login", false));
$("tabRegister").addEventListener("click", () => setActiveTab("register", false));

document.querySelector(".auth-tabs").addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault();
    const next = activeTab === "login" ? "register" : "login";
    setActiveTab(next, false);
    (next === "register" ? $("tabRegister") : $("tabLogin")).focus();
  } else if (e.key === "Home") {
    e.preventDefault();
    setActiveTab("login", false);
    $("tabLogin").focus();
  } else if (e.key === "End") {
    e.preventDefault();
    setActiveTab("register", false);
    $("tabRegister").focus();
  }
});

/* ---------------- PASSWORD VISIBILITY TOGGLES ---------------- */
const EYE_OPEN_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;

document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const targetId = btn.getAttribute("data-toggle-pw");
    const input = $(targetId);
    if (!input) return;
    const willShow = input.type === "password";
    input.type = willShow ? "text" : "password";
    btn.setAttribute("aria-pressed", String(willShow));
    btn.setAttribute("aria-label", willShow ? t("hidePw") : t("showPw"));
    btn.innerHTML = willShow ? EYE_OFF_SVG : EYE_OPEN_SVG;
  });
});

/* ---------------- PASSWORD STRENGTH METER ---------------- */
function evaluatePasswordStrength(pw) {
  if (!pw) return { level: "", text: t("pwHintDefault") };
  let score = 0;
  if (pw.length >= 6) score += 1;
  if (pw.length >= 10) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;

  if (pw.length < 6 || score <= 1) return { level: "level-weak", text: t("pwWeak") };
  if (score <= 3) return { level: "level-fair", text: t("pwFair") };
  return { level: "level-strong", text: t("pwStrong") };
}

function updatePasswordStrength() {
  const pw = $("regPassword").value;
  const fill = $("regPwStrengthFill");
  const label = $("regPwStrengthLabel");
  const res = evaluatePasswordStrength(pw);
  fill.className = `pw-strength-fill ${res.level}`.trim();
  label.className = `pw-strength-label ${res.level}`.trim();
  label.textContent = res.text;
}

$("regPassword").addEventListener("input", () => {
  updatePasswordStrength();
  if ($("regPassword").getAttribute("aria-invalid") === "true") {
    validateRegField("regPassword");
  }
});

/* ---------------- ON-BLUR FIELD VALIDATION ---------------- */
function validateLoginField(id) {
  if (id === "loginIdentifier") {
    const val = $("loginIdentifier").value.trim();
    const msg = val ? "" : t("errIdentRequired");
    setFieldError("loginIdentifier", "loginIdentifierError", msg);
    return msg;
  }
  if (id === "loginPassword") {
    const val = $("loginPassword").value;
    const msg = val ? "" : t("errPwRequired");
    setFieldError("loginPassword", "loginPasswordError", msg);
    return msg;
  }
  return "";
}

function validateRegField(id) {
  if (id === "regDisplayName") {
    const val = $("regDisplayName").value.trim();
    const msg = (val.length >= 2 && val.length <= 50) ? "" : t("errDisplayName");
    setFieldError("regDisplayName", "regDisplayNameError", msg);
    return msg;
  }
  if (id === "regUsername") {
    const val = $("regUsername").value.trim();
    const msg = USERNAME_RE.test(val) ? "" : t("errUsername");
    setFieldError("regUsername", "regUsernameError", msg);
    return msg;
  }
  if (id === "regEmail") {
    const val = $("regEmail").value.trim();
    const msg = (!val || EMAIL_RE.test(val)) ? "" : t("errEmail");
    setFieldError("regEmail", "regEmailError", msg);
    return msg;
  }
  if (id === "regPassword") {
    const val = $("regPassword").value;
    const msg = (val.length >= 6 && val.length <= 72) ? "" : t("errPwMin");
    setFieldError("regPassword", "regPasswordError", msg);
    return msg;
  }
  if (id === "regConfirmPassword") {
    const pw = $("regPassword").value;
    const cfm = $("regConfirmPassword").value;
    const msg = (cfm && cfm === pw) ? "" : t("errPwMismatch");
    setFieldError("regConfirmPassword", "regConfirmPasswordError", msg);
    return msg;
  }
  return "";
}

["loginIdentifier", "loginPassword"].forEach((id) => {
  $(id).addEventListener("blur", () => validateLoginField(id));
  $(id).addEventListener("input", () => {
    if ($(id).getAttribute("aria-invalid") === "true") validateLoginField(id);
  });
});

["regDisplayName", "regUsername", "regEmail", "regPassword", "regConfirmPassword"].forEach((id) => {
  $(id).addEventListener("blur", () => validateRegField(id));
  $(id).addEventListener("input", () => {
    if ($(id).getAttribute("aria-invalid") === "true") validateRegField(id);
  });
});

/* ---------------- SUBMIT HANDLERS ---------------- */
function setLoading(kind, busy) {
  if (kind === "login") {
    $("loginSubmitBtn").disabled = busy;
    $("loginSpinner").hidden = !busy;
    $("loginSubmitText").textContent = busy ? t("loginBusy") : t("loginCta");
  } else if (kind === "register") {
    $("registerSubmitBtn").disabled = busy;
    $("registerSpinner").hidden = !busy;
    $("registerSubmitText").textContent = busy ? t("registerBusy") : t("registerCta");
  } else if (kind === "guest") {
    $("guestContinueBtn").disabled = busy;
    const span = $("guestContinueBtn").querySelector("span");
    if (span) span.textContent = busy ? t("guestBusy") : t("guestBtn");
  }
}

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const summary = [];
  const e1 = validateLoginField("loginIdentifier");
  if (e1) summary.push({ fieldId: "loginIdentifier", message: e1 });
  const e2 = validateLoginField("loginPassword");
  if (e2) summary.push({ fieldId: "loginPassword", message: e2 });

  if (summary.length) {
    showErrorSummary(summary, true);
    return;
  }

  $("errorSummary").hidden = true;
  setLoading("login", true);
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: $("loginIdentifier").value.trim(),
        password: $("loginPassword").value,
        remember: $("loginRemember").checked,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const items = [];
      const fieldMap = { identifier: ["loginIdentifier", "loginIdentifierError"], password: ["loginPassword", "loginPasswordError"] };
      if (data.errors && typeof data.errors === "object") {
        Object.entries(data.errors).forEach(([k, msg]) => {
          if (fieldMap[k]) {
            setFieldError(fieldMap[k][0], fieldMap[k][1], msg);
            items.push({ fieldId: fieldMap[k][0], message: msg });
          }
        });
      }
      if (!items.length) {
        items.push({ fieldId: "loginIdentifier", message: data.error || t("errNetwork") });
      }
      showErrorSummary(items, true);
      return;
    }
    window.location.href = "/";
  } catch (_) {
    showErrorSummary([{ fieldId: null, message: t("errNetwork") }], true);
  } finally {
    setLoading("login", false);
  }
});

$("registerForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fields = ["regDisplayName", "regUsername", "regEmail", "regPassword", "regConfirmPassword"];
  const summary = [];
  fields.forEach((id) => {
    const msg = validateRegField(id);
    if (msg) summary.push({ fieldId: id, message: msg });
  });

  if (summary.length) {
    showErrorSummary(summary, true);
    return;
  }

  $("errorSummary").hidden = true;
  setLoading("register", true);
  try {
    const res = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        display_name: $("regDisplayName").value.trim(),
        username: $("regUsername").value.trim(),
        email: $("regEmail").value.trim(),
        password: $("regPassword").value,
        confirm_password: $("regConfirmPassword").value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const items = [];
      const fieldMap = {
        display_name: ["regDisplayName", "regDisplayNameError"],
        username: ["regUsername", "regUsernameError"],
        email: ["regEmail", "regEmailError"],
        password: ["regPassword", "regPasswordError"],
        confirm_password: ["regConfirmPassword", "regConfirmPasswordError"],
      };
      if (data.errors && typeof data.errors === "object") {
        Object.entries(data.errors).forEach(([k, msg]) => {
          if (fieldMap[k]) {
            setFieldError(fieldMap[k][0], fieldMap[k][1], msg);
            items.push({ fieldId: fieldMap[k][0], message: msg });
          }
        });
      }
      if (!items.length) {
        items.push({ fieldId: "regUsername", message: data.error || t("errNetwork") });
      }
      showErrorSummary(items, true);
      return;
    }
    window.location.href = "/";
  } catch (_) {
    showErrorSummary([{ fieldId: null, message: t("errNetwork") }], true);
  } finally {
    setLoading("register", false);
  }
});

$("guestContinueBtn").addEventListener("click", async () => {
  setLoading("guest", true);
  try {
    const res = await fetch("/api/auth/guest", { method: "POST" });
    if (res.ok) {
      window.location.href = "/";
      return;
    }
    showErrorSummary([{ fieldId: null, message: t("errNetwork") }], true);
  } catch (_) {
    showErrorSummary([{ fieldId: null, message: t("errNetwork") }], true);
  } finally {
    setLoading("guest", false);
  }
});

/* ---------------- AMBIENT MOTION PAUSE CONTROL (R-39) ---------------- */
let motionPaused = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const PAUSE_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>`;
const PLAY_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>`;

function updateMotionButtonLabel() {
  const btn = $("motionToggleBtn");
  const stage = $("rhythmStage");
  if (!btn || !stage) return;
  stage.classList.toggle("motion-paused", motionPaused);
  btn.setAttribute("aria-pressed", String(motionPaused));
  const label = motionPaused ? t("resumeMotion") : t("pauseMotion");
  btn.setAttribute("aria-label", label);
  btn.setAttribute("title", label);
  btn.innerHTML = motionPaused ? PLAY_ICON : PAUSE_ICON;
}

$("motionToggleBtn")?.addEventListener("click", () => {
  motionPaused = !motionPaused;
  updateMotionButtonLabel();
});

/* ---------------- UTILITY TOGGLES & INITIAL TAB DETECTION ---------------- */
$("themeToggle").addEventListener("click", () => {
  applyTheme(currentTheme === "dark" ? "light" : "dark");
});

$("langToggle").addEventListener("click", () => {
  applyLanguage(currentLang === "vi" ? "en" : "vi");
});

applyLanguage(currentLang);

const params = new URLSearchParams(window.location.search);
if (params.get("mode") === "register") {
  setActiveTab("register", false);
} else {
  // If no accounts exist yet on this machine, gently guide user to Create Account tab
  fetch("/api/auth/me")
    .then((r) => r.json())
    .then((d) => {
      if (d && d.user_count === 0) {
        setActiveTab("register", false);
      }
    })
    .catch(() => {});
}
