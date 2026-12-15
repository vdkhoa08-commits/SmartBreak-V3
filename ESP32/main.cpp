#include <Arduino.h>
#include <Wire.h>
#include <Preferences.h>
#include <math.h>
#include <string.h>
#include <driver/gpio.h>
#include <soc/gpio_reg.h>

// ================= Transport selection =================
// 0 = USB Serial only. 1 = also stream over Wi-Fi UDP (batched 5 samples/packet = 10 pkt/s)
// so the device runs reliably on battery without Wi-Fi congestion.
#define USE_WIFI 1

#if USE_WIFI
#include <WiFi.h>
#include <WiFiUdp.h>
#include "secrets.h"                     // Copy secrets.example.h -> secrets.h (excluded from Git)
IPAddress LAPTOP_IP(192, 168, 137, 1);   // Fallback IP (Windows Mobile Hotspot). Auto-discovered via broadcast!
const uint16_t LAPTOP_PORT = 5005;       // = SB_UDP_PORT on the laptop
const uint16_t LOCAL_PORT = 5006;        // ESP32 receives commands here
const uint32_t UNICAST_TIMEOUT_MS = 20000;
const uint8_t UDP_BATCH_SAMPLES = 5;     // Pack 5 IMU samples (100ms) per UDP packet -> 10 pkt/s (5x lighter)

WiFiUDP udp;
bool udpStarted = false;
IPAddress discoveredLaptopIp(0, 0, 0, 0);
bool laptopDiscovered = false;
uint32_t lastLaptopRxMs = 0;
uint32_t lastWifiRetryMs = 0;

char udpBatchBuf[1024];
size_t udpBatchLen = 0;
uint8_t udpBatchCount = 0;
uint32_t udpBatchFirstMs = 0;
#endif

// ================= LCD I2C - custom driver =================
class LcdI2C {
public:
  LcdI2C(uint8_t addr = 0x27) : _addr(addr) {}
  void begin() {
    delay(50);
    // HD44780 standard reset sequence (safe against soft reboots without power cycle)
    sendNibble(0x30);
    delay(5);
    sendNibble(0x30);
    delayMicroseconds(150);
    sendNibble(0x30);
    delayMicroseconds(150);
    sendNibble(0x20); // switch to 4-bit mode
    delayMicroseconds(150);

    send(0x28, 0); // 4-bit, 2 lines, 5x8 font
    delayMicroseconds(50);
    send(0x0C, 0); // display ON, cursor OFF, blink OFF
    delayMicroseconds(50);
    send(0x06, 0); // entry mode: auto-increment
    delayMicroseconds(50);
    clear();
  }
  void sendNibble(uint8_t nibble) {
    uint8_t val = (nibble & 0xF0) | 0x08; // backlight ON (bit 3)
    Wire.beginTransmission(_addr);
    Wire.write(val);
    Wire.write((uint8_t)(val | 0x04)); // EN = 1
    Wire.write((uint8_t)(val & ~0x04)); // EN = 0 (latches nibble)
    Wire.endTransmission();
    delayMicroseconds(50);
  }
  void send(uint8_t data, uint8_t mode) {
    uint8_t high = mode | (data & 0xF0) | 0x08;
    uint8_t low  = mode | ((data << 4) & 0xF0) | 0x08;
    uint8_t seq[6] = {high, (uint8_t)(high | 0x04), (uint8_t)(high & ~0x04),
                      low, (uint8_t)(low | 0x04), (uint8_t)(low & ~0x04)};
    Wire.beginTransmission(_addr);
    for (uint8_t i = 0; i < 6; i++) {
      Wire.write(seq[i]);
    }
    Wire.endTransmission();
    delayMicroseconds(45); // HD44780 execution time
  }
  void clear() { send(0x01, 0); delay(3); }
  void moveTo(uint8_t col, uint8_t row) {
    send(0x80 | (col + (row ? 0x40 : 0x00)), 0);
  }
  void putstr(const char *text) { while (*text) send((uint8_t)*text++, 1); }
private:
  uint8_t _addr;
};

// ================= Hardware configuration =================
#define PIN_SDA 21
#define PIN_SCL 22
#define PIN_BUZZER 5
#define PIN_BUZZER_BOOST 18
#define PIN_VIBE 4
#define MPU_ADDR 0x68
#define LCD_ADDR 0x27

// 0 = Active Buzzer (còi chủ động: cấp điện DC HIGH 100% là kêu to nhất).
// 1 = Passive Buzzer (còi thụ động: cần xung tần số PWM).
#define BUZZER_IS_PASSIVE 0

LcdI2C lcd(LCD_ADDR);

// Safe Office Mode defaults (30 / 45 / 60 min) prevent false Level 3 alarms if Wi-Fi drops.
// Dynamically overridden whenever the server sends SYNC,<sit>,<lvl>,<l1>,<l2>,<l3>.
uint32_t activeLvl1Sec = 1800;
uint32_t activeLvl2Sec = 2700;
uint32_t activeLvl3Sec = 3600;

const uint32_t SAMPLE_INTERVAL_MS = 20; // 50 Hz
const uint32_t TARGET_STEPS = 5;
const uint32_t SERVER_SYNC_TIMEOUT_MS = 8000;
const uint32_t OFFLINE_BOOT_GRACE_MS = 8000;
const uint8_t OFFLINE_WIN_SAMPLES = 50; // 1.0 s window at 50 Hz

String activity = "UNKNOWN";
uint32_t motionlessSeconds = 0;
uint32_t stepCount = 0;
uint32_t stepsSinceReset = 0;
uint32_t lastStepMs = 0;
uint32_t lastSampleMs = 0;
uint32_t lastSecondMs = 0;
uint32_t lastLcdMs = 0;
uint32_t lastStatusMs = 0;
bool alertActive = false;
int8_t serverAlertLevel = -1;     // -1 = standalone timer; 0..3 = synced directly from Web Server
uint32_t lastServerSyncMs = 0;
uint32_t lastServerSitVal = 0;
uint32_t lastServerSitChangeMs = 0;
uint32_t serverRecSec = 0;
uint32_t serverRecTargetSec = 0;
uint32_t lastServerRecSecVal = 0;
uint32_t lastServerRecChangeMs = 0;
uint32_t serverRecSteps = 0;
uint32_t serverRecTargetSteps = 0;

// ================= Hybrid Offline Standalone Engine =================
// Completely passive while synced with Python Server (only learns upright ref when STANDING still).
// Automatically activates after 8 s without server SYNC so the wearable works independently.
Preferences offlinePrefs;
bool offlineActive = false;
// Default upright gravity unit vector calibrated from physical hardware (models/calibration.json)
float offlineRefX = -0.0915f;
float offlineRefY = -0.9915f;
float offlineRefZ = -0.0928f;
uint32_t lastOfflineRefSaveMs = 0;

// 1-second (50-sample) lightweight feature accumulators (zero heap usage)
float offSumAx = 0.0f, offSumAy = 0.0f, offSumAz = 0.0f;
float offSumAccMag = 0.0f, offSumAccMagSq = 0.0f, offSumGyroMag = 0.0f;
uint8_t offWinCount = 0;
float offLastTiltDeg = 90.0f;
String offPrevVote = "";
uint32_t offStandRecoverySec = 0;
uint32_t offSitGraceSec = 0;

// 50 Hz streaming StepDetector (C++ port of SERVER/features.py StepDetector + cadence guard)
struct OfflineStepDetector {
  bool initialized = false;
  float gravity = 9.81f;
  float lp = 0.0f;
  float prevLp = 0.0f;
  bool rising = false;
  float gyroLp = 0.0f;
  float peakAvg = 0.0f;
  uint32_t lastPeakMs = 0;
  uint32_t recentMs[8] = {0};
  uint8_t recentIdx = 0;
  uint8_t pendingSteps = 0;
  uint32_t lastPendingMs = 0;

  void resetPending() {
    pendingSteps = 0;
    lastPendingMs = 0;
  }

  uint8_t countRecent(uint32_t now, uint32_t windowMs) const {
    uint8_t c = 0;
    for (uint8_t i = 0; i < 8; i++) {
      if (recentMs[i] > 0 && (now - recentMs[i]) <= windowMs) c++;
    }
    return c;
  }

  bool update(uint32_t now, float ax, float ay, float az,
              float gx, float gy, float gz, bool alertVibeOn) {
    float mag = sqrtf(ax * ax + ay * ay + az * az);
    float gyro = sqrtf(gx * gx + gy * gy + gz * gz);
    if (!initialized) {
      gravity = mag;
      initialized = true;
    }
    gravity += 0.02f * (mag - gravity);
    float dyn = mag - gravity;
    prevLp = lp;
    lp += 0.35f * (dyn - lp);
    gyroLp += 0.35f * (gyro - gyroLp);

    bool detected = false;
    if (lp > prevLp) {
      rising = true;
    } else if (rising) {
      rising = false;
      float peak = prevLp;
      float minPeak = alertVibeOn ? 1.6f : 1.0f;
      float minGyro = alertVibeOn ? 35.0f : 20.0f;
      float thresh = fmaxf(minPeak, 0.4f * peakAvg);
      if (peak >= thresh && gyroLp >= minGyro && (now - lastPeakMs) >= 250) {
        lastPeakMs = now;
        peakAvg = (peakAvg > 0.0f) ? (0.7f * peakAvg + 0.3f * peak) : peak;
        recentMs[recentIdx] = now;
        recentIdx = (uint8_t)((recentIdx + 1) % 8);
        detected = true;
      }
    }
    return detected;
  }
};

OfflineStepDetector offlineStepDet;

static inline uint32_t elapsedMsSince(uint32_t now, uint32_t sinceMs) {
  // Signed subtraction guards against both uint32_t rollover and now slightly predating sinceMs.
  int32_t diff = (int32_t)(now - sinceMs);
  return (diff > 0) ? (uint32_t)diff : 0UL;
}

bool isServerSynced(uint32_t now) {
  return (serverAlertLevel >= 0) && (elapsedMsSince(now, lastServerSyncMs) < SERVER_SYNC_TIMEOUT_MS);
}

void loadOfflineRef() {
  if (offlinePrefs.begin("smartbreak", true)) {
    float rx = offlinePrefs.getFloat("ref_x", offlineRefX);
    float ry = offlinePrefs.getFloat("ref_y", offlineRefY);
    float rz = offlinePrefs.getFloat("ref_z", offlineRefZ);
    offlinePrefs.end();
    float n = sqrtf(rx * rx + ry * ry + rz * rz);
    if (n > 0.8f && n < 1.2f) {
      offlineRefX = rx / n;
      offlineRefY = ry / n;
      offlineRefZ = rz / n;
    }
  }
}

void maybeLearnOfflineRef(uint32_t now, float ux, float uy, float uz) {
  float dot = ux * offlineRefX + uy * offlineRefY + uz * offlineRefZ;
  // Blend gently into RAM so minor strap shifts adapt seamlessly
  float nx = 0.8f * offlineRefX + 0.2f * ux;
  float ny = 0.8f * offlineRefY + 0.2f * uy;
  float nz = 0.8f * offlineRefZ + 0.2f * uz;
  float norm = sqrtf(nx * nx + ny * ny + nz * nz);
  if (norm < 0.5f) return;
  offlineRefX = nx / norm;
  offlineRefY = ny / norm;
  offlineRefZ = nz / norm;

  // Persist to NVS only if angle shifted > ~3 deg and at most once per 30 s
  if (dot < 0.9986f && (lastOfflineRefSaveMs == 0 || (now - lastOfflineRefSaveMs >= 30000))) {
    if (offlinePrefs.begin("smartbreak", false)) {
      offlinePrefs.putFloat("ref_x", offlineRefX);
      offlinePrefs.putFloat("ref_y", offlineRefY);
      offlinePrefs.putFloat("ref_z", offlineRefZ);
      offlinePrefs.end();
      lastOfflineRefSaveMs = now;
    }
  }
}

// Buzzer driver (supports both Passive PWM resonance & Active DC 100%, drives both D5 & D18 at 40mA)
uint32_t lastBuzzerFreq = 0;

#if BUZZER_IS_PASSIVE
  #if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
    void setupBuzzer() {
      ledcAttach(PIN_BUZZER, 2700, 8);
      ledcAttach(PIN_BUZZER_BOOST, 2700, 8);
      gpio_set_drive_capability((gpio_num_t)PIN_BUZZER, GPIO_DRIVE_CAP_3);
      gpio_set_drive_capability((gpio_num_t)PIN_BUZZER_BOOST, GPIO_DRIVE_CAP_3);
      ledcWriteTone(PIN_BUZZER, 0);
      ledcWriteTone(PIN_BUZZER_BOOST, 0);
      lastBuzzerFreq = 0;
    }
    void buzzerTone(uint32_t freq) {
      if (freq == lastBuzzerFreq) return;
      lastBuzzerFreq = freq;
      ledcWriteTone(PIN_BUZZER, freq);
      ledcWriteTone(PIN_BUZZER_BOOST, freq);
    }
  #else
    #define BUZZER_CH 0
    void setupBuzzer() {
      ledcSetup(BUZZER_CH, 2700, 8);
      ledcAttachPin(PIN_BUZZER, BUZZER_CH);
      ledcAttachPin(PIN_BUZZER_BOOST, BUZZER_CH);
      gpio_set_drive_capability((gpio_num_t)PIN_BUZZER, GPIO_DRIVE_CAP_3);
      gpio_set_drive_capability((gpio_num_t)PIN_BUZZER_BOOST, GPIO_DRIVE_CAP_3);
      ledcWriteTone(BUZZER_CH, 0);
      lastBuzzerFreq = 0;
    }
    void buzzerTone(uint32_t freq) {
      if (freq == lastBuzzerFreq) return;
      lastBuzzerFreq = freq;
      ledcWriteTone(BUZZER_CH, freq);
    }
  #endif
  void buzzerOn() { buzzerTone(2700); }
  void buzzerOff() { buzzerTone(0); }
#else
  const uint32_t BUZZER_PIN_MASK = (1UL << PIN_BUZZER) | (1UL << PIN_BUZZER_BOOST);
  void setupBuzzer() {
    pinMode(PIN_BUZZER, OUTPUT);
    pinMode(PIN_BUZZER_BOOST, OUTPUT);
    gpio_set_drive_capability((gpio_num_t)PIN_BUZZER, GPIO_DRIVE_CAP_3);
    gpio_set_drive_capability((gpio_num_t)PIN_BUZZER_BOOST, GPIO_DRIVE_CAP_3);
    // Atomic single-cycle register write eliminates inter-pin skew & shoot-through current
    REG_WRITE(GPIO_OUT_W1TC_REG, BUZZER_PIN_MASK);
    lastBuzzerFreq = 0;
  }
  void buzzerTone(uint32_t freq) {
    bool on = (freq > 0);
    if ((on ? 1UL : 0UL) == lastBuzzerFreq) return;
    lastBuzzerFreq = on ? 1UL : 0UL;
    if (on) {
      REG_WRITE(GPIO_OUT_W1TS_REG, BUZZER_PIN_MASK);
    } else {
      REG_WRITE(GPIO_OUT_W1TC_REG, BUZZER_PIN_MASK);
    }
  }
  void buzzerOn() { buzzerTone(1); }
  void buzzerOff() { buzzerTone(0); }
#endif

void writeMpu(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission(true);
}

bool readMpu(float &ax, float &ay, float &az,
             float &gx, float &gy, float &gz) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)14, (uint8_t)true) != 14) return false;

  int16_t rawAx = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawAy = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawAz = (int16_t)((Wire.read() << 8) | Wire.read());
  Wire.read(); Wire.read(); // temperature
  int16_t rawGx = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawGy = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rawGz = (int16_t)((Wire.read() << 8) | Wire.read());

  // MPU6050: +/-8g => 4096 LSB/g; +/-500 deg/s => 65.5 LSB/(deg/s)
  ax = rawAx / 4096.0f * 9.80665f;
  ay = rawAy / 4096.0f * 9.80665f;
  az = rawAz / 4096.0f * 9.80665f;
  gx = rawGx / 65.5f;
  gy = rawGy / 65.5f;
  gz = rawGz / 65.5f;
  return true;
}

bool vibeOn = false;

void setVibe(bool on) {
  if (vibeOn == on) return;
  vibeOn = on;
  digitalWrite(PIN_VIBE, on ? HIGH : LOW);
}

#if USE_WIFI
void sendUdpRaw(IPAddress dest, const char *payload, size_t len) {
  if (!udpStarted || WiFi.status() != WL_CONNECTED || len == 0) return;
  if (dest == IPAddress(0, 0, 0, 0)) return;
  udp.beginPacket(dest, LAPTOP_PORT);
  udp.write((const uint8_t *)payload, len);
  udp.endPacket();
}

void flushUdpBatch() {
  if (udpBatchCount == 0 || udpBatchLen == 0) {
    udpBatchCount = 0;
    udpBatchLen = 0;
    return;
  }
  // Only stream high-rate sample batches over Unicast to avoid router broadcast throttling.
  if (laptopDiscovered && discoveredLaptopIp != IPAddress(0, 0, 0, 0)) {
    sendUdpRaw(discoveredLaptopIp, udpBatchBuf, udpBatchLen);
  }
  udpBatchLen = 0;
  udpBatchCount = 0;
}

void queueSampleUdp(const char *line) {
  if (!udpStarted || WiFi.status() != WL_CONNECTED) return;
  if (!laptopDiscovered) return; // Wait for 1 Hz discovery handshake before streaming 50 Hz samples

  size_t len = strlen(line);
  if (udpBatchLen + len + 2 >= sizeof(udpBatchBuf)) {
    flushUdpBatch();
  }
  if (udpBatchCount == 0) {
    udpBatchFirstMs = millis();
  }
  memcpy(udpBatchBuf + udpBatchLen, line, len);
  udpBatchLen += len;
  udpBatchBuf[udpBatchLen++] = '\n';
  udpBatchCount++;

  if (udpBatchCount >= UDP_BATCH_SAMPLES || (millis() - udpBatchFirstMs >= 120)) {
    flushUdpBatch();
  }
}
#endif

// Send one JSON line to the laptop over Serial (and optimized UDP when enabled).
void emitLine(const char *line, bool isHeartbeat = false, bool isSample = false) {
  Serial.print(line);
  Serial.print('\n');
#if USE_WIFI
  if (!udpStarted || WiFi.status() != WL_CONNECTED) return;

  if (isSample) {
    queueSampleUdp(line);
    return;
  }

  // Non-sample packet (status heartbeat or instant event like break_confirmed)
  flushUdpBatch();

  char pktBuf[240];
  size_t len = strlen(line);
  if (len + 2 > sizeof(pktBuf)) len = sizeof(pktBuf) - 2;
  memcpy(pktBuf, line, len);
  pktBuf[len++] = '\n';

  uint32_t now = millis();
  bool unicastFresh = laptopDiscovered && (now - lastLaptopRxMs < UNICAST_TIMEOUT_MS);

  if (laptopDiscovered && discoveredLaptopIp != IPAddress(0, 0, 0, 0)) {
    sendUdpRaw(discoveredLaptopIp, pktBuf, len);
  }

  // Only emit lightweight 1 Hz discovery broadcast when laptop IP is unknown or timed out.
  if (!unicastFresh && isHeartbeat) {
    IPAddress bcast = WiFi.broadcastIP();
    if (bcast == IPAddress(0, 0, 0, 0)) {
      bcast = IPAddress(255, 255, 255, 255);
    }
    sendUdpRaw(bcast, pktBuf, len);
    if (LAPTOP_IP != bcast && LAPTOP_IP != discoveredLaptopIp) {
      sendUdpRaw(LAPTOP_IP, pktBuf, len);
    }
  }
#endif
}

void printSensorJson(float ax, float ay, float az,
                     float gx, float gy, float gz) {
  // "v" tells the laptop whether the alert output is active during this sample,
  // so vibration is not mistaken for walking / steps.
  char buf[192];
  snprintf(buf, sizeof(buf),
    "{\"type\":\"sample\",\"ms\":%lu,\"ax\":%.4f,\"ay\":%.4f,\"az\":%.4f,"
    "\"gx\":%.4f,\"gy\":%.4f,\"gz\":%.4f,\"v\":%d}",
    (unsigned long)millis(), ax, ay, az, gx, gy, gz, vibeOn ? 1 : 0
  );
  emitLine(buf, false, true);
}

uint8_t currentAlertLevel() {
  if (isServerSynced(millis())) {
    return (uint8_t)serverAlertLevel;
  }
  if (motionlessSeconds >= activeLvl3Sec) return 3;
  if (motionlessSeconds >= activeLvl2Sec) return 2;
  if (motionlessSeconds >= activeLvl1Sec) return 1;
  return 0;
}

void clearAlertOutputs();
bool alertPaused();

void completeOfflineBreakReset() {
  motionlessSeconds = 0;
  stepsSinceReset = 0;
  offStandRecoverySec = 0;
  offSitGraceSec = 0;
  offlineStepDet.resetPending();
  serverAlertLevel = -1;
  clearAlertOutputs();
  emitLine("{\"type\":\"event\",\"event\":\"break_confirmed_offline\"}", true, false);
}

void processOfflineSample(uint32_t now, float ax, float ay, float az,
                          float gx, float gy, float gz) {
  bool synced = isServerSynced(now);

  // Always keep StepDetector filter warm at 50 Hz so handoff to offline is instant
  bool stepPeak = offlineStepDet.update(now, ax, ay, az, gx, gy, gz, vibeOn || alertActive);

  // Credit offline steps only when standalone mode is active and thigh is upright (not sitting)
  if (!synced && offlineActive) {
    if (offlineStepDet.pendingSteps > 0 && (now - offlineStepDet.lastPendingMs) > 3000) {
      offlineStepDet.resetPending();
    }
    if (stepPeak && offLastTiltDeg < 52.0f && activity != "SITTING" && activity != "NOT_WORN") {
      offlineStepDet.pendingSteps++;
      offlineStepDet.lastPendingMs = now;
      if (offlineStepDet.countRecent(now, 2600) >= 2) {
        uint8_t addSteps = offlineStepDet.pendingSteps;
        offlineStepDet.resetPending();
        stepCount += addSteps;
        stepsSinceReset += addSteps;
        lastStepMs = now;
        if (stepsSinceReset >= TARGET_STEPS && (motionlessSeconds > 0 || currentAlertLevel() >= 1)) {
          completeOfflineBreakReset();
        }
      }
    }
  } else {
    offlineStepDet.resetPending();
  }

  // Accumulate 1.0 s (50-sample) window kinematics
  float accMag = sqrtf(ax * ax + ay * ay + az * az);
  float gyroMag = sqrtf(gx * gx + gy * gy + gz * gz);
  offSumAx += ax;
  offSumAy += ay;
  offSumAz += az;
  offSumAccMag += accMag;
  offSumAccMagSq += accMag * accMag;
  offSumGyroMag += gyroMag;
  offWinCount++;

  if (offWinCount < OFFLINE_WIN_SAMPLES) return;

  float invN = 1.0f / (float)offWinCount;
  float meanAx = offSumAx * invN;
  float meanAy = offSumAy * invN;
  float meanAz = offSumAz * invN;
  float accMean = offSumAccMag * invN;
  float accVar = offSumAccMagSq * invN - accMean * accMean;
  float accStd = (accVar > 0.0f) ? sqrtf(accVar) : 0.0f;
  float gyroMean = offSumGyroMag * invN;

  offSumAx = offSumAy = offSumAz = 0.0f;
  offSumAccMag = offSumAccMagSq = offSumGyroMag = 0.0f;
  offWinCount = 0;

  float meanNorm = sqrtf(meanAx * meanAx + meanAy * meanAy + meanAz * meanAz);
  float ux = 0.0f, uy = -1.0f, uz = 0.0f;
  float tiltDeg = 90.0f;
  if (meanNorm > 1e-4f) {
    ux = meanAx / meanNorm;
    uy = meanAy / meanNorm;
    uz = meanAz / meanNorm;
    float cosV = ux * offlineRefX + uy * offlineRefY + uz * offlineRefZ;
    if (cosV > 1.0f) cosV = 1.0f;
    if (cosV < -1.0f) cosV = -1.0f;
    tiltDeg = acosf(cosV) * 57.2957795f;
  }
  offLastTiltDeg = tiltDeg;

  if (synced) {
    // Online mode: NEVER touch activity/timers/alerts; only passively learn standing gravity ref.
    offlineActive = false;
    offPrevVote = "";
    offStandRecoverySec = 0;
    offSitGraceSec = 0;
    if (activity == "STANDING" && gyroMean <= 15.0f && accStd <= 0.60f) {
      maybeLearnOfflineRef(now, ux, uy, uz);
    }
    return;
  }

  // Wait 8 s after boot before engaging standalone mode so Wi-Fi/Server discovery shows normally
  if (now < OFFLINE_BOOT_GRACE_MS) return;

  if (!offlineActive) {
    offlineActive = true;
    serverAlertLevel = -1;
    offPrevVote = "";
    offStandRecoverySec = 0;
    offSitGraceSec = 0;
  }

  // Lightweight rule-based posture classifier (matches SERVER/app.py _rule_based_classify + cadence)
  uint8_t recentSteps = offlineStepDet.countRecent(now, 2600);
  const char *raw = "STANDING";
  if (accStd < 0.04f && gyroMean < 2.5f) {
    raw = "NOT_WORN";
  } else if (tiltDeg < 50.0f &&
             ((recentSteps >= 2 && accStd > 0.45f && gyroMean > 18.0f) ||
              (accStd > 0.85f && gyroMean > 30.0f))) {
    raw = "WALKING";
  } else if (tiltDeg >= 40.0f) {
    raw = "SITTING";
  } else {
    raw = "STANDING";
  }

  // 2-window hysteresis prevents posture flicker; switch immediately out of UNKNOWN on boot
  if (activity == "UNKNOWN" || offPrevVote == raw) {
    activity = raw;
  }
  offPrevVote = raw;
}

void updateTimer(uint32_t now) {
  uint32_t deltaMs = elapsedMsSince(now, lastSecondMs);
  if (deltaMs < 1000) return;
  uint32_t elapsedSeconds = deltaMs / 1000;
  lastSecondMs += elapsedSeconds * 1000;

  bool serverSynced = isServerSynced(now);
  if (activity == "SITTING") {
    // Tick locally every 1s for smooth LCD updates; pause if server intentionally holds the count (e.g. Snooze).
    if (!serverSynced || (elapsedMsSince(now, lastServerSitChangeMs) < 2500)) {
      motionlessSeconds += elapsedSeconds;
    }
    // Offline anti-cheat: sitting back down >5 s before completing break resets recovery progress
    if (!serverSynced && offlineActive && (stepsSinceReset > 0 || offStandRecoverySec > 0)) {
      offSitGraceSec += elapsedSeconds;
      if (offSitGraceSec > 5) {
        stepsSinceReset = 0;
        offStandRecoverySec = 0;
        offSitGraceSec = 0;
      }
    }
  } else if (serverSynced && alertPaused() && serverRecTargetSec > 0) {
    if ((elapsedMsSince(now, lastServerRecChangeMs) < 2500) && serverRecSec < serverRecTargetSec) {
      uint32_t nextRec = serverRecSec + elapsedSeconds;
      serverRecSec = (nextRec > serverRecTargetSec) ? serverRecTargetSec : nextRec;
    }
  } else if (!serverSynced && offlineActive && alertPaused()) {
    offSitGraceSec = 0;
    uint8_t lvl = currentAlertLevel();
    if (lvl == 1) {
      offStandRecoverySec += elapsedSeconds;
      uint32_t lv1StandGoal = (activeLvl1Sec < 60) ? 5 : 60;
      if (offStandRecoverySec >= lv1StandGoal) {
        completeOfflineBreakReset();
      }
    }
  }
}

// Alert output is paused while the user is STANDING or WALKING: they already got up,
// and alert outputs would disturb the MPU6050 while their steps are being counted.
// The sitting timer is only cleared after TARGET_STEPS steps (or RESET).
bool alertPaused() {
  return activity == "STANDING" || activity == "WALKING";
}

void updateAlert(uint32_t now) {
  uint8_t lvl = currentAlertLevel();
  if (lvl >= 1 && alertPaused()) {
    buzzerOff();
    setVibe(false);
    alertActive = true;
  } else if (lvl >= 3) {
    // LEVEL 3 (Khẩn cấp): Đèn LED D4 chớp Strobe cực nhanh (125ms SÁNG / 125ms TẮT)
    // Còi chủ động: giữ DC HIGH 100% liên tục để đạt âm lượng tối đa (không ngắt quãng)
    setVibe((now % 250) < 125);
#if BUZZER_IS_PASSIVE
    buzzerTone((now % 360) < 180 ? 2500 : 3200);
#else
    buzzerOn();
#endif
    alertActive = true;
  } else if (lvl == 2) {
    // LEVEL 2 (Cảnh báo vừa): Đèn LED D4 chớp nhanh + Còi kêu Bíp-Bíp rõ ràng (350ms BẬT / 250ms TẮT)
    // 350ms đủ dài để còi chủ động lên hết biên độ âm lượng
    bool onPhase = (now % 600) < 350;
    if (onPhase) {
      buzzerTone(2700);
      setVibe(true);
    } else {
      buzzerOff();
      setVibe(false);
    }
    alertActive = true;
  } else if (lvl == 1) {
    // LEVEL 1 (Nhắc nhẹ): Đèn LED D4 chớp chậm (500ms SÁNG / 500ms TẮT) + Còi bíp ngắn 220ms mỗi 2 giây
    setVibe((now % 1000) < 500);
    if ((now % 2000) < 220) {
      buzzerTone(2400);
    } else {
      buzzerOff();
    }
    alertActive = true;
  } else {
    buzzerOff();
    setVibe(false);
    alertActive = false;
  }
}

void updateLcd(uint32_t now) {
  if (now - lastLcdMs < 200) return;
  lastLcdMs = now;

  static char prevLine0[17] = "";
  static char prevLine1[17] = "";

  char line0[17], line1[17];
  uint8_t lvl = currentAlertLevel();
  bool serverSynced = isServerSynced(now);
  if (!serverSynced && offlineActive) {
    snprintf(line0, sizeof(line0), "%s [OFF]", activity.c_str());
    for (size_t i = strlen(line0); i < 16; i++) line0[i] = ' ';
    line0[16] = '\0';
  } else {
    const char *shortActivity = activity.c_str();
    snprintf(line0, sizeof(line0), "%-16.16s", shortActivity);
  }

  if (serverSynced && alertPaused() && serverRecTargetSec > 0) {
    if (serverRecTargetSteps > 0) {
      snprintf(line1, sizeof(line1), "R:%lus/%lu %lu/%lu",
        (unsigned long)serverRecSec, (unsigned long)serverRecTargetSec,
        (unsigned long)serverRecSteps, (unsigned long)serverRecTargetSteps);
    } else {
      snprintf(line1, sizeof(line1), "STAND %lu/%lus",
        (unsigned long)serverRecSec, (unsigned long)serverRecTargetSec);
    }
  } else if (!serverSynced && offlineActive && lvl == 1 && alertPaused() && stepsSinceReset == 0) {
    uint32_t lv1StandGoal = (activeLvl1Sec < 60) ? 5 : 60;
    snprintf(line1, sizeof(line1), "STAND %lu/%lus",
      (unsigned long)offStandRecoverySec, (unsigned long)lv1StandGoal);
  } else if (lvl >= 1 && alertPaused()) {
    snprintf(line1, sizeof(line1), "WALK %lu/%lu STEPS",
      (unsigned long)stepsSinceReset, (unsigned long)TARGET_STEPS);
  } else if (lvl >= 1) {
    snprintf(line1, sizeof(line1), "L%u! %02lu:%02lu S:%lu",
      (unsigned)lvl,
      (unsigned long)(motionlessSeconds / 60),
      (unsigned long)(motionlessSeconds % 60),
      (unsigned long)stepsSinceReset);
#if USE_WIFI
  } else if (activity == "UNKNOWN" && WiFi.status() != WL_CONNECTED) {
    snprintf(line1, sizeof(line1), "NO WIFI:%-8.8s", WIFI_SSID);
  } else if (activity == "UNKNOWN" && !laptopDiscovered) {
    snprintf(line1, sizeof(line1), "WIFI OK:WAIT PC");
#endif
  } else {
    snprintf(line1, sizeof(line1), "Sit:%02lu:%02lu S:%lu",
      (unsigned long)(motionlessSeconds / 60),
      (unsigned long)(motionlessSeconds % 60),
      (unsigned long)stepsSinceReset);
  }
  // Pad to 16 chars so leftovers from a longer previous text are erased.
  for (size_t i = strlen(line1); i < 16; i++) line1[i] = ' ';
  line1[16] = '\0';

  // Only write to I2C LCD when text actually changes (reduces I2C bus load & prevents flicker).
  if (strcmp(line0, prevLine0) != 0) {
    lcd.moveTo(0, 0);
    lcd.putstr(line0);
    strcpy(prevLine0, line0);
  }
  if (strcmp(line1, prevLine1) != 0) {
    lcd.moveTo(0, 1);
    lcd.putstr(line1);
    strcpy(prevLine1, line1);
  }
}

void clearAlertOutputs() {
  buzzerOff();
  setVibe(false);
  alertActive = false;
}

void handleCommand(String cmd) {
  cmd.trim();
  if (cmd.startsWith("ACTIVITY,")) {
    String next = cmd.substring(9);
    next.trim();
    if (next == "SITTING" || next == "STANDING" ||
        next == "WALKING" || next == "NOT_WORN" || next == "OTHER_MOVEMENT" ||
        next == "UNKNOWN") {
      activity = next;
    }
  } else if (cmd.startsWith("SYNC,")) {
    // Format: SYNC,<sit>,<lvl>[,<l1>,<l2>,<l3>[,<rec_sec>,<rec_tsec>,<rec_steps>,<rec_tsteps>]]
    long vals[9] = {0};
    int count = 0;
    int pos = cmd.indexOf(',') + 1;
    while (pos > 0 && count < 9) {
      int nextComma = cmd.indexOf(',', pos);
      String token = (nextComma >= 0) ? cmd.substring(pos, nextComma) : cmd.substring(pos);
      vals[count++] = token.toInt();
      if (nextComma < 0) break;
      pos = nextComma + 1;
    }
    if (count >= 2) {
      uint32_t nowMs = millis();
      if (vals[0] >= 0) {
        uint32_t srvSit = (uint32_t)vals[0];
        if (srvSit == 0) {
          motionlessSeconds = 0;
          lastServerSitVal = 0;
          lastServerSitChangeMs = nowMs;
          lastSecondMs = nowMs;
        } else if (srvSit != lastServerSitVal) {
          lastServerSitVal = srvSit;
          lastServerSitChangeMs = nowMs;
          if (srvSit > motionlessSeconds || (motionlessSeconds - srvSit) >= 2) {
            motionlessSeconds = srvSit;
            lastSecondMs = nowMs;
          }
        } else if (nowMs - lastServerSitChangeMs >= 2500) {
          motionlessSeconds = srvSit;
        }
      }
      if (vals[1] >= 0 && vals[1] <= 3) {
        serverAlertLevel = (int8_t)vals[1];
        lastServerSyncMs = nowMs;
        offlineActive = false;
        offStandRecoverySec = 0;
        offSitGraceSec = 0;
        offlineStepDet.resetPending();
        if (vals[1] == 0) clearAlertOutputs();
      }
    }
    if (count >= 5) {
      long l1 = vals[2], l2 = vals[3], l3 = vals[4];
      if (l1 >= 5 && l1 < l2 && l2 < l3 && l3 <= 14400) {
        activeLvl1Sec = (uint32_t)l1;
        activeLvl2Sec = (uint32_t)l2;
        activeLvl3Sec = (uint32_t)l3;
      }
    }
    if (count >= 9) {
      uint32_t nowMs = millis();
      uint32_t srvRec = (vals[5] >= 0) ? (uint32_t)vals[5] : 0;
      if (srvRec == 0) {
        serverRecSec = 0;
        lastServerRecSecVal = 0;
        lastServerRecChangeMs = nowMs;
      } else if (srvRec != lastServerRecSecVal) {
        lastServerRecSecVal = srvRec;
        lastServerRecChangeMs = nowMs;
        if (srvRec > serverRecSec || (serverRecSec - srvRec) >= 2) {
          serverRecSec = srvRec;
        }
      } else if (nowMs - lastServerRecChangeMs >= 2500) {
        serverRecSec = srvRec;
      }
      serverRecTargetSec = (vals[6] >= 0) ? (uint32_t)vals[6] : 0;
      serverRecSteps = (vals[7] >= 0) ? (uint32_t)vals[7] : 0;
      serverRecTargetSteps = (vals[8] >= 0) ? (uint32_t)vals[8] : 0;
    }
  } else if (cmd.startsWith("ALERT,")) {
    int lvl = cmd.substring(6).toInt();
    if (lvl >= 0 && lvl <= 3) {
      serverAlertLevel = (int8_t)lvl;
      lastServerSyncMs = millis();
      offlineActive = false;
      offStandRecoverySec = 0;
      offSitGraceSec = 0;
      offlineStepDet.resetPending();
      if (lvl == 0) clearAlertOutputs();
    }
  } else if (cmd == "STEP") {
    stepCount++;
    stepsSinceReset++;
    lastStepMs = millis();
    bool serverSynced = isServerSynced(millis());
    // Only auto-reset locally when running standalone (offline); server is authoritative when synced
    if (!serverSynced && stepsSinceReset >= TARGET_STEPS) {
      motionlessSeconds = 0;
      stepsSinceReset = 0;
      serverAlertLevel = 0;
      clearAlertOutputs();
      emitLine("{\"type\":\"event\",\"event\":\"break_confirmed\"}");
    }
  } else if (cmd == "RESET") {
    uint32_t nowMs = millis();
    motionlessSeconds = 0;
    stepsSinceReset = 0;
    serverAlertLevel = 0;
    offlineActive = false;
    offStandRecoverySec = 0;
    offSitGraceSec = 0;
    offlineStepDet.resetPending();
    lastServerSitVal = 0;
    lastServerSitChangeMs = nowMs;
    serverRecSec = 0;
    serverRecTargetSec = 0;
    lastServerRecSecVal = 0;
    lastServerRecChangeMs = nowMs;
    serverRecSteps = 0;
    serverRecTargetSteps = 0;
    lastSecondMs = nowMs;
    clearAlertOutputs();
  }
}

void setup() {
  Serial.begin(115200);
  Serial.setTimeout(5);
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(100000);

  lcd.begin();
  setupBuzzer();
  buzzerOff();
  pinMode(PIN_VIBE, OUTPUT);
  digitalWrite(PIN_VIBE, LOW);
  vibeOn = false;

  // Silent startup self-test: flash LED D4 briefly (200ms), NO buzzer beep on boot
  setVibe(true);
  delay(200);
  setVibe(false);

  writeMpu(0x6B, 0x00); // wake MPU6050
  writeMpu(0x1C, 0x10); // +/-8g
  writeMpu(0x1B, 0x08); // +/-500 deg/s
  writeMpu(0x1A, 0x04); // DLPF ~20Hz (also attenuates vibration)
  loadOfflineRef();

  lcd.clear();
  lcd.moveTo(0, 0); lcd.putstr("SMART BREAK V3");
#if USE_WIFI
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  lastWifiRetryMs = millis();
  lcd.moveTo(0, 1); lcd.putstr("WIFI CONNECTING.");
#else
  lcd.moveTo(0, 1); lcd.putstr("ML CONNECTING...");
#endif
  delay(1000);
  lcd.clear();

  uint32_t now = millis();
  lastSampleMs = lastSecondMs = now;
}

void loop() {
  uint32_t now = millis();

  // Read Serial commands without blocking sensor sampling.
  static String commandBuffer;
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') {
      handleCommand(commandBuffer);
      commandBuffer = "";
    } else if (c != '\r' && commandBuffer.length() < 80) {
      commandBuffer += c;
    }
  }

#if USE_WIFI
  // Start UDP once Wi-Fi is connected; auto-discover laptop IP & auto-retry Wi-Fi if dropped.
  if (WiFi.status() == WL_CONNECTED) {
    if (!udpStarted) {
      udp.begin(LOCAL_PORT);
      udpStarted = true;
      udpBatchLen = 0;
      udpBatchCount = 0;
      Serial.print("{\"type\":\"wifi\",\"status\":\"connected\",\"ip\":\"");
      Serial.print(WiFi.localIP());
      Serial.print("\",\"bcast\":\"");
      Serial.print(WiFi.broadcastIP());
      Serial.println("\"}");
    }
    // Drain up to 8 queued UDP packets per loop so PING/SYNC commands are never delayed.
    for (uint8_t n = 0; n < 8; n++) {
      int size = udp.parsePacket();
      if (size <= 0) break;
      IPAddress remote = udp.remoteIP();
      if (remote != IPAddress(0, 0, 0, 0)) {
        discoveredLaptopIp = remote;
        laptopDiscovered = true;
        lastLaptopRxMs = now;
      }
      char pkt[128];
      int len = udp.read(pkt, sizeof(pkt) - 1);
      if (len > 0) {
        pkt[len] = '\0';
        char *save = nullptr;
        for (char *tok = strtok_r(pkt, "\r\n", &save); tok; tok = strtok_r(nullptr, "\r\n", &save)) {
          handleCommand(String(tok));
        }
      }
    }
  } else {
    if (udpStarted) {
      udp.stop();
      udpStarted = false;
      udpBatchLen = 0;
      udpBatchCount = 0;
    }
    laptopDiscovered = false;
    if (now - lastWifiRetryMs >= 10000) {
      lastWifiRetryMs = now;
      WiFi.disconnect(false);
      WiFi.begin(WIFI_SSID, WIFI_PASS);
    }
  }
#endif

  // Refresh `now` after Serial/UDP handling so handleCommand() timestamps are never in the future of `now`.
  now = millis();

  if (elapsedMsSince(now, lastSampleMs) >= SAMPLE_INTERVAL_MS) {
    lastSampleMs += SAMPLE_INTERVAL_MS;
    // If the loop fell far behind, resynchronise instead of bursting samples.
    if (elapsedMsSince(now, lastSampleMs) > 5 * SAMPLE_INTERVAL_MS) lastSampleMs = now;
    float ax, ay, az, gx, gy, gz;
    if (readMpu(ax, ay, az, gx, gy, gz)) {
      printSensorJson(ax, ay, az, gx, gy, gz);
      processOfflineSample(now, ax, ay, az, gx, gy, gz);
    }
  }

  now = millis();
  updateTimer(now);
  updateAlert(now);
  updateLcd(now);

  if (elapsedMsSince(now, lastStatusMs) >= 1000) {
    lastStatusMs = now;
    uint8_t curLvl = currentAlertLevel();
    char buf[224];
    snprintf(buf, sizeof(buf),
      "{\"type\":\"status\",\"activity\":\"%s\",\"sitting_seconds\":%lu,"
      "\"steps_total\":%lu,\"steps_since_reset\":%lu,\"alert_level\":%d,"
      "\"alert\":%s,\"paused\":%s}",
      activity.c_str(),
      (unsigned long)motionlessSeconds,
      (unsigned long)stepCount,
      (unsigned long)stepsSinceReset,
      (int)curLvl,
      alertActive ? "true" : "false",
      (curLvl >= 1 && alertPaused()) ? "true" : "false"
    );
    emitLine(buf, true, false);
  }
}
