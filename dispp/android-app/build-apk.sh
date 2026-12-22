#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK_ROOT="${ANDROID_SDK_ROOT:-/opt/homebrew/share/android-commandlinetools}"
JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}"
export PATH="$JAVA_HOME/bin:$PATH"

BUILD_TOOLS="$SDK_ROOT/build-tools/34.0.0"
PLATFORM_JAR="$SDK_ROOT/platforms/android-34/android.jar"

BUILD_DIR="$SCRIPT_DIR/build"
GEN_DIR="$BUILD_DIR/gen"
OBJ_DIR="$BUILD_DIR/obj"
DEX_DIR="$BUILD_DIR/dex"
RES_ZIP="$BUILD_DIR/res.zip"
UNALIGNED_APK="$BUILD_DIR/Dispp-unaligned.apk"
ALIGNED_APK="$BUILD_DIR/Dispp-aligned.apk"
FINAL_APK="$BUILD_DIR/Dispp.apk"
KEYSTORE="$SCRIPT_DIR/debug.keystore"

rm -rf "$BUILD_DIR"
mkdir -p "$GEN_DIR" "$OBJ_DIR" "$DEX_DIR"

echo "1/6 Compiling Android resources (aapt2)..."
"$BUILD_TOOLS/aapt2" compile --dir "$SCRIPT_DIR/res" -o "$RES_ZIP"

echo "2/6 Linking resources and generating R.java..."
"$BUILD_TOOLS/aapt2" link \
  -I "$PLATFORM_JAR" \
  --manifest "$SCRIPT_DIR/AndroidManifest.xml" \
  --java "$GEN_DIR" \
  -o "$UNALIGNED_APK" \
  "$RES_ZIP"

echo "3/6 Compiling Java sources (javac)..."
find "$SCRIPT_DIR/src" "$GEN_DIR" -name "*.java" > "$BUILD_DIR/sources.txt"
javac -source 11 -target 11 \
  -classpath "$PLATFORM_JAR" \
  -d "$OBJ_DIR" \
  @"$BUILD_DIR/sources.txt"

echo "4/6 Converting bytecode to DEX (d8)..."
CLASS_FILES=()
while IFS= read -r f; do
  CLASS_FILES+=("$f")
done < <(find "$OBJ_DIR" -name "*.class")

"$BUILD_TOOLS/d8" \
  --lib "$PLATFORM_JAR" \
  --min-api 26 \
  --output "$DEX_DIR" \
  "${CLASS_FILES[@]}"

echo "5/6 Packaging classes.dex into APK..."
(cd "$DEX_DIR" && zip -q -u "$UNALIGNED_APK" classes.dex)
"$BUILD_TOOLS/zipalign" -f 4 "$UNALIGNED_APK" "$ALIGNED_APK"

echo "6/6 Signing APK (debug key)..."
if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" \
    -storepass android \
    -alias disppdebug \
    -keypass android \
    -keyalg RSA \
    -keysize 2048 \
    -validity 10000 \
    -dname "CN=Dispp, O=Dispp, C=US" >/dev/null 2>&1
fi

"$BUILD_TOOLS/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-pass pass:android \
  --key-pass pass:android \
  --ks-key-alias disppdebug \
  --out "$FINAL_APK" \
  "$ALIGNED_APK"

"$BUILD_TOOLS/apksigner" verify "$FINAL_APK"
echo ""
echo "SUCCESS! Built signed Android APK:"
echo "  $FINAL_APK"
ls -lh "$FINAL_APK"
