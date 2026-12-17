#!/bin/zsh
set -eu
cd "${0:A:h}"
/usr/bin/python3 -m venv .venv
.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt
bundle="BB Studio.app/Contents"
mkdir -p "$bundle/MacOS"
cp macOS/Info.plist "$bundle/"
swiftc macOS/BBStudio.swift -o "$bundle/MacOS/BBStudio"
codesign --force --sign - "BB Studio.app"
echo "BB Studio.app을 열어 주세요."
