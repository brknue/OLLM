#!/bin/bash
# Runs inside the Android emulator job: installs the APK, runs the in-app self-test (downloads Qwen3.5 0.8B,
# loads it with wllama and asks a question), then takes screenshots of the real interface.
set -u
APK="$1"; OUT="$2"
mkdir -p "$OUT"
adb install -r "$APK" || exit 1
check_model() {
adb logcat -c
adb shell dumpsys webviewupdate | grep "Current WebView"
adb shell am start -n app.ollm.android/.EmulatorCheck
result=""
for i in $(seq 1 120); do
  sleep 5
  if (( i % 6 == 0 )); then adb logcat -d -s OLLM:I | tail -6; fi
  result=$(adb logcat -d -s OLLM:I | grep -o 'OLLM_SELFTEST .*' | tail -1)
  [ -n "$result" ] && break
  if adb logcat -d -s OLLM:I | grep -q 'Uncaught'; then break; fi
  if ! adb shell pidof app.ollm.android >/dev/null; then echo "App exited during self-test"; break; fi
done
adb logcat -d >> "$OUT/logcat.txt"
adb exec-out screencap -p > "$OUT/01-selftest.png"
adb logcat -d -s OLLM:I AndroidRuntime:E chromium:E | tail -50
echo "SELFTEST: ${result:-none}"
echo "${result:-none}" >> "$OUT/selftest.txt"
echo "$result" | grep -q '"ok":true'
}
# Android can report boot complete before its first network is ready.
# Wait for host resolution only on the fresh download, never on the offline restart.
adb shell svc wifi enable
adb shell svc data enable
for attempt in $(seq 1 24); do
  if adb shell ping -c 1 -W 1 huggingface.co 2>&1 | grep -q '^PING '; then
    echo "Model host resolved on attempt $attempt"
    break
  fi
  sleep 3
done
check_model || exit 1
adb shell am force-stop app.ollm.android
adb shell svc wifi disable
adb shell svc data disable
adb shell cmd connectivity airplane-mode enable
sleep 3
test "$(adb shell settings get global airplane_mode_on | tr -d '\r')" = 1 || exit 1
echo 'Cold launch in airplane mode'
check_model || exit 1
echo "$result" | grep -q '"cached":true' || exit 1
adb shell cmd connectivity airplane-mode disable
adb shell svc wifi enable
adb shell svc data enable
# The normal interface: start screen, drawer, models and settings.
adb shell am force-stop app.ollm.android
adb shell am start -n app.ollm.android/.MainActivity
sleep 8; adb exec-out screencap -p > "$OUT/02-start.png"
adb shell input keyevent KEYCODE_BACK; sleep 2; adb exec-out screencap -p > "$OUT/03-after-back.png"
adb shell am start -n app.ollm.android/.MainActivity; sleep 3
adb shell cmd uimode night yes; sleep 4; adb exec-out screencap -p > "$OUT/04-dark.png"
adb shell cmd uimode night no; sleep 4; adb exec-out screencap -p > "$OUT/05-light.png"
echo "$result" | grep -q '"ok":true'
