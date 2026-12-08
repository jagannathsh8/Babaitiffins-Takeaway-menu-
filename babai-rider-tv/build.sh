#!/usr/bin/env bash
# Builds Babai Rider TV (dist/BabaiRiderTV.apk) without the Android SDK:
#   tools/get-tools.sh <tools dir>      (once)
#   ./build.sh <tools dir>
# Shared code, copied in at build time (one source for each):
#   ../babai-screens/src: Net.java, Petpooja.java (finding and reading the Petpooja billing PC), Voice.java
#   ../babai-hub/console/screens: the rider screen page and its files (the Console's own page)
# Signed with $RT_KS (default keystore/babai-rider-tv.p12, kept out of git). Keep that file safe:
# every update must be signed with the same key, or the TVs refuse it.
set -euo pipefail
TOOLS=$(realpath "$1"); HERE=$(cd "$(dirname "$0")" && pwd)
VERSION_CODE=1
VERSION_NAME=1.0.0
KS="${RT_KS:-$HERE/keystore/babai-rider-tv.p12}"; KS_PASS="${RT_KS_PASS:-babai-rider-tv}" # the signing key: never in git
SCREENS_SRC="$HERE/../babai-screens/src/com/babai/screens"
PAGES="$HERE/../babai-hub/console/screens"
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
CP_TOOLS="$TOOLS/lib/*"

echo "== shared code"
mkdir -p "$WORK/gen/com/babai/ridertv"
for f in Net Petpooja Voice; do
  sed 's/^package com\.babai\.screens;/package com.babai.ridertv;/' "$SCREENS_SRC/$f.java" > "$WORK/gen/com/babai/ridertv/$f.java"
done
printf 'package com.babai.ridertv;\n\nfinal class Version {\n    static final int CODE = %s;\n    static final String NAME = "%s";\n    private Version() {}\n}\n' "$VERSION_CODE" "$VERSION_NAME" > "$WORK/gen/com/babai/ridertv/Version.java"

echo "== tests"
mkdir -p "$WORK/t"
javac -nowarn -d "$WORK/t" -cp "$TOOLS/android-all.jar" "$HERE/src/com/babai/ridertv/RiderFeed.java" "$HERE/src/com/babai/ridertv/FeedState.java" \
  "$HERE/src/com/babai/ridertv/Reader.java" "$WORK/gen/com/babai/ridertv/Net.java" "$WORK/gen/com/babai/ridertv/Petpooja.java" "$HERE/test/RiderFeedTest.java"
java -cp "$WORK/t:$TOOLS/android-all.jar" com.babai.ridertv.RiderFeedTest

echo "== compile"
mkdir -p "$WORK/classes"
javac -nowarn --release 8 -d "$WORK/classes" -cp "$TOOLS/android-all.jar" $(find "$HERE/src" "$WORK/gen" -name '*.java')
java -cp "$CP_TOOLS" com.android.dx.command.Main --dex --min-sdk-version=21 --output="$WORK/classes.dex" "$WORK/classes"

echo "== package"
mkdir -p "$WORK/proj/assets/screens"
sed -e "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$VERSION_CODE\"/" -e "s/android:versionName=\"[^\"]*\"/android:versionName=\"$VERSION_NAME\"/" "$HERE/AndroidManifest.xml" > "$WORK/proj/AndroidManifest.xml"
cp -r "$HERE/res" "$WORK/proj/res"
for f in rider.html common.js common.css scan.js barlow-b.ttf barlow-x.ttf barlow-OFL.txt; do cp "$PAGES/$f" "$WORK/proj/assets/screens/"; done
cat > "$WORK/proj/apktool.yml" <<YML
version: 2.10.0
apkFileName: BabaiRiderTV.apk
isFrameworkApk: false
usesFramework:
  ids:
  - 1
sdkInfo:
  minSdkVersion: 21
  targetSdkVersion: 29
packageInfo:
  forcedPackageId: 127
versionInfo:
  versionCode: $VERSION_CODE
  versionName: $VERSION_NAME
doNotCompress:
- png
- ttf
- resources.arsc
YML
java -cp "$CP_TOOLS" brut.apktool.Main b -o "$WORK/res.apk" "$WORK/proj" >/dev/null
(cd "$WORK" && zip -q res.apk classes.dex)
# resources.arsc stored (not compressed), as Android 11+ wants
(cd "$WORK" && unzip -q -o res.apk resources.arsc && zip -q -d res.apk resources.arsc && zip -q -0 res.apk resources.arsc)

echo "== sign"
if [ ! -f "$KS" ]; then
  mkdir -p "$(dirname "$KS")"
  keytool -genkeypair -storetype PKCS12 -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" -alias babai \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Babai Rider TV, O=Babai Tiffins" >/dev/null 2>&1
  echo "new signing key: $KS (keep a safe copy outside git; updates need the same key)"
fi
mkdir -p "$WORK/signer"
javac -nowarn --release 8 -d "$WORK/signer" -cp "$CP_TOOLS" "$HERE/tools/Sign.java"
# apksig 2.3.0 (the newest on Maven Central) signs v1 only on Java 8-11: SIGN_JAVA, else Java 11 if installed
SIGN_JAVA="${SIGN_JAVA:-$(ls /usr/lib/jvm/java-11-openjdk-*/bin/java 2>/dev/null | head -1)}"; SIGN_JAVA="${SIGN_JAVA:-java}"
mkdir -p "$HERE/dist"
"$SIGN_JAVA" --add-exports java.base/sun.security.x509=ALL-UNNAMED --add-exports java.base/sun.security.pkcs=ALL-UNNAMED --add-exports java.base/sun.security.util=ALL-UNNAMED -cp "$WORK/signer:$CP_TOOLS" Sign "$WORK/res.apk" "$HERE/dist/BabaiRiderTV.apk" "$KS" "$KS_PASS" babai
javac -nowarn --release 8 -d "$WORK/signer" -cp "$CP_TOOLS" "$HERE/tools/Verify.java"
"$SIGN_JAVA" --add-exports java.base/sun.security.x509=ALL-UNNAMED --add-exports java.base/sun.security.pkcs=ALL-UNNAMED --add-exports java.base/sun.security.util=ALL-UNNAMED -cp "$WORK/signer:$CP_TOOLS" Verify "$HERE/dist/BabaiRiderTV.apk"
unzip -v "$HERE/dist/BabaiRiderTV.apk" resources.arsc | grep -q " Stored " || { echo "resources.arsc is compressed"; exit 1; }
echo "== done: dist/BabaiRiderTV.apk ($(du -k "$HERE/dist/BabaiRiderTV.apk" | cut -f1) KB, version $VERSION_NAME / $VERSION_CODE)"
