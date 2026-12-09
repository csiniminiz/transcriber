#!/usr/bin/env python3
"""Build a native Transcriber installer for the current platform.

The installers intentionally do not contain Whisper. On first launch the app
downloads the official whisper.cpp engine and speech model into the user's
application-data folder (see the setup screen in the UI).

Usage:
    python packaging/build.py                 # build for this machine
    python packaging/build.py --arch x64      # override detected arch label

Requires PyInstaller. Windows also requires Inno Setup 6 (ISCC.exe); Linux
requires dpkg-deb and appimagetool (downloaded automatically if missing).
"""
import argparse
import os
import platform
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PKG = os.path.join(ROOT, "packaging")
DIST = os.path.join(ROOT, "dist")
BUILD = os.path.join(ROOT, "build")
ASSETS = os.path.join(PKG, "assets")
APP_ID = "com.csiniminiz.transcriber"

APPIMAGETOOL_URL = (
    "https://github.com/AppImage/appimagetool/releases/download/continuous/"
    "appimagetool-x86_64.AppImage"
)


def log(message):
    print("\n=== %s ===" % message, flush=True)


def run(command, **kwargs):
    print("+ " + " ".join(str(part) for part in command), flush=True)
    subprocess.check_call(command, **kwargs)


def app_version():
    source = open(os.path.join(ROOT, "server", "serve.py")).read()
    match = re.search(r'APP_VERSION\s*=\s*"([^"]+)"', source)
    if not match:
        raise SystemExit("APP_VERSION not found in server/serve.py")
    return match.group(1)


def arch_label(override=None):
    if override:
        return override
    machine = platform.machine().lower()
    if machine in ("arm64", "aarch64"):
        return "arm64"
    if machine in ("x86_64", "amd64", "i386", "i686"):
        return "x64"
    return machine


def _stage_web_root():
    """Collect only the files the UI needs, so the frozen build stays lean."""
    stage = os.path.join(BUILD, "webroot")
    shutil.rmtree(stage, ignore_errors=True)
    os.makedirs(os.path.join(stage, "assets"))
    shutil.copy2(os.path.join(ROOT, "index.html"), os.path.join(stage, "index.html"))
    shutil.copytree(os.path.join(ROOT, "css"), os.path.join(stage, "css"))
    shutil.copytree(os.path.join(ROOT, "js"), os.path.join(stage, "js"))
    for icon in ("icon-pixel-128.png", "icon-pixel-light-128.png"):
        shutil.copy2(os.path.join(ROOT, "assets", icon), os.path.join(stage, "assets", icon))
    shutil.copy2(os.path.join(ASSETS, "cacert.pem"), os.path.join(stage, "assets", "cacert.pem"))
    return stage


def _add_data_args(web_root):
    return ["--add-data", web_root + os.pathsep + "web"]


def _windows_version_file(path, version):
    parts = (version.split(".") + ["0", "0", "0", "0"])[:4]
    numbers = ", ".join(str(int(part)) for part in parts)
    text = """VSVersionInfo(
  ffi=FixedFileInfo(filevers=(%s), prodvers=(%s), mask=0x3f, flags=0x0,
                   OS=0x40004, fileType=0x1, subtype=0x0, date=(0, 0)),
  kids=[StringFileInfo([StringTable('040904B0', [
      StringStruct('CompanyName', 'Transcriber'),
      StringStruct('FileDescription', 'Transcriber - local speech to text'),
      StringStruct('FileVersion', '%s'),
      StringStruct('InternalName', 'Transcriber'),
      StringStruct('OriginalFilename', 'Transcriber.exe'),
      StringStruct('ProductName', 'Transcriber'),
      StringStruct('ProductVersion', '%s')])]),
    VarFileInfo([VarStruct('Translation', [1033, 1200])])])
""" % (numbers, numbers, version, version)
    with open(path, "w") as handle:
        handle.write(text)


def build_pyinstaller(version, arch):
    log("Building the Transcriber application with PyInstaller")
    shutil.rmtree(DIST, ignore_errors=True)
    os.makedirs(BUILD, exist_ok=True)

    args = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm", "--clean", "--onedir", "--name", "Transcriber",
        "--distpath", DIST,
        "--workpath", os.path.join(BUILD, "pyinstaller"),
        "--specpath", BUILD,
        "--paths", ROOT,
        "--hidden-import", "server.serve",
    ]
    args += _add_data_args(_stage_web_root())

    if os.name == "nt":
        version_file = os.path.join(BUILD, "windows-version.txt")
        _windows_version_file(version_file, version)
        args += [
            "--windowed",
            "--icon", os.path.join(ASSETS, "transcriber.ico"),
            "--version-file", version_file,
        ]
    elif sys.platform == "darwin":
        args += [
            "--windowed",
            "--icon", os.path.join(ASSETS, "transcriber.icns"),
            "--osx-bundle-identifier", APP_ID,
        ]
        if arch == "universal":
            args += ["--target-arch", "universal2"]

    run(args + [os.path.join(PKG, "launcher.py")])

    if sys.platform == "darwin":
        runner = os.path.join(DIST, "Transcriber.app", "Contents", "MacOS", "Transcriber")
    else:
        runner = os.path.join(DIST, "Transcriber", "Transcriber" + (".exe" if os.name == "nt" else ""))
    if not os.path.isfile(runner):
        raise SystemExit("PyInstaller did not produce " + runner)

    out = os.path.join(BUILD, "selftest-run.txt")
    env = dict(os.environ)
    env["TRANSCRIBER_SELFTEST"] = "1"
    env["TRANSCRIBER_SELFTEST_OUT"] = out
    if os.name == "nt":
        env["TRANSCRIBER_NO_BROWSER"] = "1"
    run([runner, "--selftest"], env=env)
    print(open(out).read().strip() if os.path.isfile(out) else "selftest output missing")
    return runner


def build_macos(version, arch):
    log("Packaging Transcriber.app into a macOS disk image")
    app = os.path.join(DIST, "Transcriber.app")
    if not os.path.isdir(app):
        raise SystemExit("PyInstaller did not produce " + app)
    resources = os.path.join(app, "Contents", "Resources")

    with open(os.path.join(PKG, "macos", "Info.plist")) as handle:
        plist = handle.read().replace("__VERSION__", version)
    with open(os.path.join(app, "Contents", "Info.plist"), "w") as handle:
        handle.write(plist)
    shutil.copy2(os.path.join(ASSETS, "transcriber.icns"),
                 os.path.join(resources, "transcriber.icns"))

    try:
        run(["codesign", "--force", "--deep", "--sign", "-", app])
    except subprocess.CalledProcessError:
        print("warning: ad-hoc code signing failed; continuing", flush=True)

    stage = os.path.join(BUILD, "dmg")
    shutil.rmtree(stage, ignore_errors=True)
    os.makedirs(stage)
    shutil.copytree(app, os.path.join(stage, "Transcriber.app"), symlinks=True)
    if not os.path.islink(os.path.join(stage, "Applications")):
        os.symlink("/Applications", os.path.join(stage, "Applications"))

    dmg = os.path.join(DIST, "Transcriber-%s-macos-%s.dmg" % (version, arch))
    run(["hdiutil", "create", "-volname", "Transcriber",
         "-srcfolder", stage, "-ov", "-format", "UDZO", dmg])
    print(dmg)
    return dmg


def _find_iscc():
    candidate = os.environ.get("ISCC")
    if candidate and os.path.isfile(candidate):
        return candidate
    found = shutil.which("iscc") or shutil.which("ISCC")
    if found:
        return found
    for base in (os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
                 os.environ.get("ProgramFiles", r"C:\Program Files")):
        for version in ("6", "5"):
            path = os.path.join(base, "Inno Setup " + version, "ISCC.exe")
            if os.path.isfile(path):
                return path
    raise SystemExit("Inno Setup 6 was not found. Install it or set the ISCC environment variable.")


def build_windows(version, arch):
    log("Building the Windows installer with Inno Setup")
    iscc = _find_iscc()
    script = os.path.join(PKG, "windows", "transcriber.iss")
    run([iscc,
         "/DMyAppVersion=" + version,
         "/DMyDist=" + os.path.join(DIST, "Transcriber"),
         "/DMyOutput=" + DIST,
         script])
    exe = os.path.join(DIST, "Transcriber-%s-windows-%s-setup.exe" % (version, arch))
    if not os.path.isfile(exe):
        raise SystemExit("Inno Setup did not produce " + exe)
    print(exe)
    return exe


def build_linux(version, arch):
    log("Building the Linux AppImage and .deb packages")
    appdir = os.path.join(BUILD, "AppDir")
    shutil.rmtree(appdir, ignore_errors=True)
    libdir = os.path.join(appdir, "usr", "lib", "transcriber")
    shutil.copytree(os.path.join(DIST, "Transcriber"), libdir, symlinks=True)

    os.makedirs(os.path.join(appdir, "usr", "share", "applications"), exist_ok=True)
    os.makedirs(os.path.join(appdir, "usr", "share", "icons", "hicolor", "1024x1024", "apps"), exist_ok=True)

    apprun = os.path.join(PKG, "linux", "AppRun")
    shutil.copy2(apprun, os.path.join(appdir, "AppRun"))
    os.chmod(os.path.join(appdir, "AppRun"), 0o755)

    desktop = os.path.join(PKG, "linux", "transcriber.desktop")
    shutil.copy2(desktop, os.path.join(appdir, "transcriber.desktop"))
    shutil.copy2(desktop, os.path.join(appdir, "usr", "share", "applications", "transcriber.desktop"))

    icon = os.path.join(ROOT, "assets", "AppIcon-1024.png")
    shutil.copy2(icon, os.path.join(appdir, "transcriber.png"))
    shutil.copy2(icon, os.path.join(appdir, "usr", "share", "icons", "hicolor", "1024x1024", "apps", "transcriber.png"))

    tool = os.environ.get("APPIMAGETOOL") or os.path.join(BUILD, "tools", "appimagetool-x86_64.AppImage")
    if not os.path.isfile(tool):
        log("Downloading appimagetool")
        os.makedirs(os.path.dirname(tool), exist_ok=True)
        urllib.request.urlretrieve(APPIMAGETOOL_URL, tool)
        os.chmod(tool, 0o755)

    appimage = os.path.join(DIST, "Transcriber-%s-linux-%s.AppImage" % (version, arch))
    env = dict(os.environ)
    env["APPIMAGE_EXTRACT_AND_RUN"] = "1"
    env["ARCH"] = "x86_64"
    run([tool, appdir, appimage], env=env)

    build_deb(version, arch)
    print(appimage)
    return appimage


def build_deb(version, arch):
    debroot = os.path.join(BUILD, "deb")
    shutil.rmtree(debroot, ignore_errors=True)
    os.makedirs(os.path.join(debroot, "DEBIAN"))
    libdir = os.path.join(debroot, "opt", "transcriber")
    shutil.copytree(os.path.join(DIST, "Transcriber"), libdir, symlinks=True)

    bindir = os.path.join(debroot, "usr", "bin")
    os.makedirs(bindir)
    os.symlink("/opt/transcriber/Transcriber", os.path.join(bindir, "transcriber"))

    appdir = os.path.join(debroot, "usr", "share", "applications")
    os.makedirs(appdir)
    shutil.copy2(os.path.join(PKG, "linux", "transcriber.desktop"),
                 os.path.join(appdir, "transcriber.desktop"))

    icondir = os.path.join(debroot, "usr", "share", "icons", "hicolor", "1024x1024", "apps")
    os.makedirs(icondir)
    shutil.copy2(os.path.join(ROOT, "assets", "AppIcon-1024.png"),
                 os.path.join(icondir, "transcriber.png"))

    installed_kb = 0
    for base, _dirs, files in os.walk(debroot):
        for name in files:
            path = os.path.join(base, name)
            if os.path.islink(path):
                continue
            installed_kb += os.lstat(path).st_size // 1024
    installed_kb += 64

    control = """Package: transcriber
Version: %s
Section: sound
Priority: optional
Architecture: %s
Installed-Size: %d
Maintainer: Transcriber <transcriber@localhost>
Depends: libc6, libstdc++6, libgomp1
Description: Local speech-to-text desktop app
 Transcriber records or opens audio and turns it into editable transcripts
 entirely on your computer using whisper.cpp.
""" % (version, "amd64" if arch == "x64" else arch, installed_kb)
    with open(os.path.join(debroot, "DEBIAN", "control"), "w") as handle:
        handle.write(control)

    deb = os.path.join(DIST, "Transcriber-%s-linux-%s.deb" % (version, arch))
    run(["dpkg-deb", "--root-owner-group", "--build", debroot, deb])
    print(deb)
    return deb


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arch", help="architecture label used in file names (arm64 or x64)")
    args = parser.parse_args()

    version = app_version()
    arch = arch_label(args.arch)
    print("Transcriber %s (%s, %s)" % (version, sys.platform, arch))

    try:
        import PyInstaller  # noqa: F401
    except ImportError:
        raise SystemExit("PyInstaller is required: python -m pip install pyinstaller")

    build_pyinstaller(version, arch)
    if sys.platform == "darwin":
        build_macos(version, arch)
    elif os.name == "nt":
        build_windows(version, arch)
    else:
        build_linux(version, arch)

    log("Artifacts in " + DIST)
    for name in sorted(os.listdir(DIST)):
        path = os.path.join(DIST, name)
        if os.path.isfile(path):
            print("  %-60s %6.1f MB" % (name, os.path.getsize(path) / 1048576))


if __name__ == "__main__":
    main()
