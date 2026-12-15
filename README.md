<div align="center">

# SmartBreak V3

**AI-Powered Wearable Posture Monitor & Verified Break Enforcement System**

*A closed-loop thigh-mounted Edge-AI wearable that detects prolonged sitting at 50 Hz, escalates multi-channel alerts, and enforces physically verified standing and walking breaks — online or completely offline.*

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Realtime%20WS-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![scikit-learn](https://img.shields.io/badge/Random%20Forest-51%20Features-F7931E?logo=scikit-learn&logoColor=white)](https://scikit-learn.org/)
[![ESP32](https://img.shields.io/badge/ESP32--WROOM--32-50%20Hz%20IMU-E7352C?logo=espressif&logoColor=white)](https://www.espressif.com/)
[![Session-CV](https://img.shields.io/badge/Session--Grouped%20CV-89.4%25%20Acc-0D7A6F)](#experimental-results)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](#license)

[Features](#key-features) • [Architecture](#system-architecture) • [Policy](#tiered-alert--physical-recovery-policy) • [Hardware](#hardware--wiring) • [Evaluation](#experimental-results) • [Quick Start](#quick-start)

</div>

---

## Overview

Conventional desktop break reminders fail for two fundamental reasons:

1. **Blind countdown timers** — they have no physical posture awareness and fire false alarms even after you leave your desk.
2. **Trivial dismissal** — a single click on *Dismiss* or *Mute* defeats the reminder without any real physical movement.

**SmartBreak V3** closes this loop using a **50 Hz outer-thigh IMU wearable (ESP32 + MPU6050)** paired with a **51-feature Random Forest classifier**, a **3-stage transition & gait guard**, and a **tiered physical recovery engine**. Alarms stop the moment you stand up, but your sitting timer only resets after you complete verified standing time and cadence-validated walking steps.

---

## Key Features

- **50 Hz Strap-Invariant Posture Classification**
  Extracts **51 features** (30 time-domain stats, 12 magnitude/dynamic/correlation features, 7 gravity-referenced orientation features, and 2 Hann-windowed rFFT gait spectrum features) over `2.0 s` sliding windows (`50%` overlap) to classify `SITTING`, `STANDING`, `WALKING`, and `NOT_WORN`.
- **3-Stage Transition & Gait Reconciliation**
  Fuses `0.8 s` trailing kinematics with a per-sample, gyro-gated, vibration-immune `StepDetector` (`0.25 s` lockout) to eliminate false `WALKING` spikes during sit-to-stand transitions and active buzzer vibrations.
- **Hybrid Online ML + Offline Standalone Engine**
  Runs the full 300-tree Random Forest on the FastAPI server while passively learning the user's upright gravity reference into ESP32 **NVS Flash** (wear-protected: writes only on `> 3.03°` shift and `>= 30 s` interval). If Wi-Fi drops for `> 8 s`, the wearable seamlessly switches to an on-chip zero-heap posture & step engine (`[OFF]` mode on LCD).
- **Tiered Escalating Alerts & Zero-Bypass Recovery**
  Escalates across **3 alert levels** (ESP32 LED strobe + dual-pin atomic active buzzer, Windows Toast notifications, Windows CoreAudio alarm override, and fullscreen web lockout). Includes disciplined snooze quotas at Lv1–Lv2, **zero snooze / zero bypass at Lv3**, and a **5-second sit-back anti-cheat grace period**.
- **Dual-Portal Web Platform**
  - **User Portal (`/`):** Live sitting cycle ring, real-time recovery countdown & step progress, daily posture journey, and work-rhythm presets (`Standard Office`, `Pomodoro`, `Strict Focus`, `Showcase Demo`).
  - **Admin ML Lab (`/admin`):** 25 Hz live IMU waveform telemetry, 2-second upright calibration, labelled session recording, in-browser Random Forest retraining, confusion matrix diagnostics, and Serial/UDP transport switching.
- **Built-in 50 Hz Hardware Simulator**
  Test the complete ML pipeline, alert escalation, and physical recovery flow immediately on any laptop — **no ESP32 hardware required**.

---

## System Architecture

```mermaid
flowchart LR
    subgraph ESP["Wearable Node (ESP32-WROOM-32)"]
        IMU["MPU6050 IMU<br/>50 Hz · 20 Hz DLPF"] --> TX["Batched UDP :5005<br/>5 samples/pkt (10 pkt/s)"]
        IMU --> OFF["Hybrid Offline Engine<br/>Zero-Heap Rule + NVS Ref"]
        RX["10-Arg SYNC / Alerts<br/>UDP :5006 or Serial"] --> ACT["LCD 1602 (1s Timer)<br/>Atomic Buzzer D5+D18 · LED D4"]
    end

    subgraph SRV["Python FastAPI Server"]
        ING["50 Hz Ingestion<br/>2.0s Window · 1.0s Hop"] --> FEAT["51-Feature Extractor<br/>Time · Tilt · rFFT"]
        ING --> STEP["StepDetector<br/>Gyro-Gated · 0.25s Lock"]
        FEAT --> RF["Random Forest (300 Trees)<br/>+ 0.8s Transition & Gait Guard"]
        STEP --> RF
        RF --> POL["Tiered Policy Engine (0.25s)<br/>Lv0-Lv3 · 5s Sit-Back Grace"]
    end

    subgraph WEB["Dual-Portal Web & Desktop"]
        UI["User Portal (/) &amp; Admin ML Lab (/admin)<br/>WebSocket · CoreAudio · Win Toast"]
    end

    TX -->|"50 Hz JSON + 1 Hz Status"| ING
    POL -->|"ACTIVITY / SYNC / STEP / RESET"| RX
    POL <-->|"Live State &amp; Control"| UI
```

---

## Tiered Alert & Physical Recovery Policy

Standing up immediately silences alarms for comfort, while resetting the sitting timer requires completing the full physical recovery target. Sitting back down for **`> 5.0 s`** before finishing resets partial recovery progress to `0`.

| Alert Level | Standard Office Sit | Standard Recovery Goal | Showcase Demo Sit | Demo Recovery Goal | Hardware & Web Enforcement |
| :---: | :---: | :--- | :---: | :--- | :--- |
| **Lv 0 · Normal** | `< 30 min` | None | `< 10 s` | None | Smooth `1s` LCD clock · Focus Ring |
| **Lv 1 · Gentle** | `30 min` | **`60 s` stand** | `10 s` | **`5 s` stand** | Slow LED + 220 ms beep · Toast · Up to `2×` Snooze |
| **Lv 2 · Warning** | `45 min` | **`90 s` + `10` steps** | `15 s` | **`8 s` + `3` steps** | 350/250 ms LED + buzzer pulse · Chime · Snooze |
| **Lv 3 · Lockout** | `60 min` | **`120 s` + `20` steps** | `20 s` | **`20 s` + `5` steps** | 125 ms strobe + 100% DC buzzer · CoreAudio · **No Snooze** |

---

## Hardware & Wiring

| Component | ESP32 Pin / Interface | Key Specification |
| :--- | :--- | :--- |
| **MCU** | `ESP32-WROOM-32` | 240 MHz Dual-Core, 2.4 GHz Wi-Fi UDP (batched `10 pkt/s`) + USB Serial (`115200`) |
| **MPU6050 6-Axis IMU** | `SDA GPIO 21` · `SCL GPIO 22` (`0x68`) | `±8g` (`4096 LSB/g`), `±500 °/s` (`65.5 LSB/(°/s)`), `20 Hz` hardware DLPF, `50 Hz` stream |
| **LCD 1602 I2C** | `SDA GPIO 21` · `SCL GPIO 22` (`0x27`) | Custom single-transaction 4-bit HD44780 driver, `200 ms` diff-cached updates |
| **Active Buzzer** | `GPIO 5 + GPIO 18` (paralleled) | `GPIO_DRIVE_CAP_3` (~40 mA/pin), single-cycle atomic `GPIO_OUT_W1TS/W1TC_REG` drive |
| **Alert LED / Vibe** | `GPIO 4 (D4)` | Level 1–3 visual strobe (`500 ms` / `350 ms` / `125 ms`) |
| **Power & Enclosure** | `18650 5V Shield` + V4 3D Case | Outer-right thigh mount (`USB-C ↑ Hip`), dual Velcro straps (`SmartBreak_3DPrint/`) |

---

## Experimental Results

To prevent temporal data leakage across 50%-overlapping windows, `SERVER/train_model.py` enforces **Session-Grouped Cross-Validation (`StratifiedGroupKFold` grouped strictly by `session_id`)** whenever every class has `>= 2` independent sessions — no recording session ever appears in both train and test folds.

- **Dataset:** `1,274` windows (`2.0 s` @ `50 Hz`) across `19` independent sessions (`NOT_WORN: 134`, `SITTING: 567`, `STANDING: 345`, `WALKING: 228`)
- **Model:** `RandomForestClassifier(n_estimators=300, max_depth=16, min_samples_leaf=2, class_weight="balanced")`
- **Out-of-Session 2-Fold CV:** **`89.40%` Accuracy** · **`88.99%` Macro F1**

| True \ Predicted | `NOT_WORN` | `SITTING` | `STANDING` | `WALKING` | Precision | Recall | F1-Score | Support |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`NOT_WORN`** | **134** | 0 | 0 | 0 | `1.000` | `1.000` | **`1.000`** | 134 |
| **`SITTING`** | 0 | **559** | 1 | 7 | `0.938` | `0.986` | **`0.961`** | 567 |
| **`STANDING`** | 0 | 37 | **221** | 87 | `0.982` | `0.641` | **`0.775`** | 345 |
| **`WALKING`** | 0 | 0 | 3 | **225** | `0.705` | `0.987` | **`0.823`** | 228 |

> **Runtime Note:** The raw single-window `STANDING → WALKING` overlap (87 windows caused by subtle weight shifting across strap placements) is resolved at runtime by `_reconcile_transition_and_gait()` (`SERVER/app.py`), which folds stationary upright predictions back into `STANDING` unless `>= 2` cadence-verified steps occur within `2.6 s`.

---

## Quick Start

### 1. Clone & Install Python Dependencies

```bash
git clone https://github.com/vdkhoa08-commits/SmartBreak-V3.git
cd SmartBreak-V3

python -m venv .venv
# Windows PowerShell
.\.venv\Scripts\Activate.ps1
# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
```

### 2. Run the Server

**Windows (1-click launcher with auto-browser & optional Cloudflare Tunnel):**
```bat
run_smartbreak.bat
```

**Manual / Cross-Platform:**
```bash
uvicorn SERVER.app:app --host 127.0.0.1 --port 8080
```

Open in your browser:
- **User Portal / Login:** `http://127.0.0.1:8080/`
- **Admin ML Lab:** `http://127.0.0.1:8080/admin`

> **No ESP32 on hand?** Open `/admin`, start the **Demo Simulator (50 Hz)**, switch to the **Showcase Demo** profile, and test sitting, alert escalation, and walking recovery right in your browser.

### 3. Flash ESP32 Firmware (Hardware Mode)

1. Copy the Wi-Fi credentials template:
   ```bash
   cp ESP32/SmartBreak_V3/secrets.example.h ESP32/SmartBreak_V3/secrets.h
   ```
2. Edit `ESP32/SmartBreak_V3/secrets.h` with your **2.4 GHz** Wi-Fi SSID and password (a phone hotspot or Windows Mobile Hotspot works best for demos).
3. Open `ESP32/SmartBreak_V3/SmartBreak_V3.ino` in **Arduino IDE**, select board **ESP32 Dev Module**, and upload.
4. Strap the wearable to the outer right thigh (`USB-C` facing up toward the hip), stand still for 2 seconds, and click **Calibrate (2 s)** in `/admin`.

### 4. Optional Mobile Access (Cloudflare Tunnel)

Download `cloudflared` from [Cloudflare Releases](https://github.com/cloudflare/cloudflared/releases) into the project root (excluded from Git) and run `run_smartbreak.bat` — or manually:
```bash
cloudflared tunnel --url http://127.0.0.1:8080
```

---

## Project Structure

```text
SmartBreak_Web_V3/
├── ESP32/
│   ├── main.cpp                   # PlatformIO-compatible mirror of SmartBreak_V3.ino
│   └── SmartBreak_V3/
│       ├── SmartBreak_V3.ino      # 50 Hz IMU, batched UDP, custom LCD, atomic buzzer, Hybrid Offline Engine
│       └── secrets.example.h      # Wi-Fi credential template (copy to secrets.h; gitignored)
├── SERVER/
│   ├── app.py                     # FastAPI server, ML inference, gait guard, tiered policy, WebSocket & SYNC
│   ├── features.py                # 51-feature extractor (time, orientation, rFFT) & streaming StepDetector
│   ├── train_model.py             # Session-grouped StratifiedGroupKFold training & diagnostics export
│   ├── transport.py               # USB Serial & Wi-Fi UDP (:5005) transports with auto-discovery PING
│   ├── user_auth.py               # PBKDF2-SHA256 user/guest auth, HttpOnly cookies, IP rate limiting
│   ├── audio_guard.py             # Windows CoreAudio volume unmute/override & restore guard
│   ├── notifier.py                # Windows desktop Toast notification helper
│   └── simulator.py               # 50 Hz synthetic 6-axis IMU posture & gait simulator
├── WEB/
│   ├── user.html / user.js / user.css       # User Focus Portal (EN/VI, light/dark)
│   ├── index.html / dashboard.js / style.css # Admin ML Lab & Telemetry Console
│   ├── login.html / admin_login.html        # Authentication pages
│   ├── auth.js / auth.css / fonts.css       # Shared auth & typography styles
├── DATA/
│   ├── settings.example.json      # Default policy & transport configuration template
│   └── training_features.csv      # 1,274 labelled windows across 19 sessions
├── models/
│   ├── activity_model.joblib      # Trained 300-tree Random Forest + embedded CV diagnostics
│   └── calibration.json           # Upright standing gravity reference vector
├── SmartBreak_3DPrint/
│   ├── SmartBreak_Body_V4.stl     # Final V4 3D-printable enclosure body
│   ├── SmartBreak_Lid_V4.stl      # Final V4 3D-printable enclosure lid
│   └── README_IN_3D_V4.txt        # 3D printing specifications
├── run_smartbreak.bat             # Windows 1-click startup script
├── stop_smartbreak.bat            # Windows cleanup script
└── requirements.txt               # Python dependencies
```

---

## Team & Academic Attribution

Developed for **Introduction to Engineering — Engineering Day Exhibition** at **Ho Chi Minh City University of Technology (HCMUT), VNU-HCM**.

- **Instructor:** Lê Nhật Tân
- **Team Members:**
  1. Trương Ngọc Minh Tú *(Team Leader)*
  2. Nguyễn Đăng Huy
  3. Phạm Nguyễn Quốc Trung
  4. Nguyễn Gia Huy
  5. Vũ Đăng Khoa
  6. Nguyễn Quỳnh Anh

---

## License

This project is released under the **MIT License**.
