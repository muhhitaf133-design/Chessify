#!/bin/bash
# Membuat Chessify.apk. Butuh JDK dan Android SDK (ANDROID_HOME).
set -e
cd "$(dirname "$0")"
if [ -n "$ANDROID_HOME" ] && [ -d "$ANDROID_HOME/build-tools" ]; then
  BT="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)"
  export PATH="$BT:$PATH"
  JAR="$ANDROID_HOME/platforms/$(ls "$ANDROID_HOME/platforms" | grep -E '^android-[0-9]+$' | sort -V | tail -1)/android.jar"
else
  JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
fi
rm -rf out && mkdir -p out/classes
aapt2 compile --dir res -o out/res.zip
aapt2 link -I "$JAR" --manifest AndroidManifest.xml -o out/base.apk out/res.zip \
  --min-sdk-version 26 --target-sdk-version 34 --version-code 1 --version-name 1.0
javac --release 8 -classpath "$JAR" -d out/classes $(find src -name '*.java')
if command -v d8 >/dev/null; then
  d8 --min-api 26 --lib "$JAR" --output out $(find out/classes -name '*.class')
else
  dalvik-exchange --dex --min-sdk-version=26 --output=out/classes.dex out/classes
fi
zip -qj out/base.apk out/classes.dex
zipalign -f 4 out/base.apk out/aligned.apk
KS="${KEYSTORE:-out/debug.keystore}"
[ -f "$KS" ] || keytool -genkeypair -keystore "$KS" -storepass android -keypass android -alias chessify \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Chessify"
apksigner sign --ks "$KS" --ks-pass pass:android --out out/Chessify.apk out/aligned.apk
apksigner verify out/Chessify.apk
echo "Selesai: android/out/Chessify.apk"
