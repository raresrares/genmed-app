"""Writes GenMed.xcodeproj (project file + shared scheme).

    python3 ios/tools/generate_project.py

The project uses folder-synchronized groups (Xcode 16+): every file under GenMed/ and GenMedTests/ is part of
its target automatically, so the project file only changes when targets or build settings change.
Per-environment values live in Config/*.xcconfig (Debug, Staging, Release); no secrets anywhere.
"""
from pathlib import Path

NAME = "GenMed"
TESTS = NAME + "Tests"
ROOT = Path(__file__).resolve().parents[1]
CONFIGS = ["Debug", "Staging", "Release"]

KEYS = """project maingroup products appref testref appsync testsync configgroup cfgshared cfgdebug cfgstaging cfgrelease
infoplist apptarget appsources appframeworks appresources testtarget testsources testframeworks testresources proxy
dependency projlist projdebug projstaging projrelease applist appdebug appstaging apprelease testlist testdebug
teststaging testrelease""".split()
I = {k: f"6E{n:022X}" for n, k in enumerate(KEYS, start=1)}


def project_config(name):
    debug = name == "Debug"
    debug_fmt = "dwarf" if debug else '"dwarf-with-dsym"'
    lines = [
        "ALWAYS_SEARCH_USER_PATHS = NO;",
        "ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS = YES;",
        "CLANG_ENABLE_MODULES = YES;",
        "CLANG_ENABLE_OBJC_ARC = YES;",
        "COPY_PHASE_STRIP = NO;",
        f"DEBUG_INFORMATION_FORMAT = {debug_fmt};",
        "ENABLE_STRICT_OBJC_MSGSEND = YES;",
        "ENABLE_USER_SCRIPT_SANDBOXING = YES;",
        "ENABLE_TESTABILITY = YES;" if debug else "ENABLE_NS_ASSERTIONS = NO;",
        "GCC_C_LANGUAGE_STANDARD = gnu17;",
        "GCC_NO_COMMON_BLOCKS = YES;",
        "IPHONEOS_DEPLOYMENT_TARGET = 17.0;",
        "LOCALIZATION_PREFERS_STRING_CATALOGS = YES;",
        f"MTL_ENABLE_DEBUG_INFO = {'INCLUDE_SOURCE' if debug else 'NO'};",
        f"ONLY_ACTIVE_ARCH = {'YES' if debug else 'NO'};",
        "SDKROOT = iphoneos;",
        f"SWIFT_ACTIVE_COMPILATION_CONDITIONS = \"{'DEBUG $(inherited)' if debug else '$(inherited)'}\";",
        f"SWIFT_COMPILATION_MODE = {'singlefile' if debug else 'wholemodule'};",
        f"SWIFT_OPTIMIZATION_LEVEL = \"{'-Onone' if debug else '-O'}\";",
        "SWIFT_VERSION = 6.0;",
    ]
    if debug:
        lines.append("GCC_OPTIMIZATION_LEVEL = 0;")
    else:
        lines.append("VALIDATE_PRODUCT = YES;")
    return build_config(I["proj" + name.lower()], name, lines)


def app_config(name):
    lines = [
        "ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;",
        "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME = AccentColor;",
        "CODE_SIGN_STYLE = Automatic;",
        "ENABLE_PREVIEWS = YES;",
        "GENERATE_INFOPLIST_FILE = YES;",
        "INFOPLIST_FILE = Config/Info.plist;",
        "INFOPLIST_KEY_CFBundleDisplayName = genMed;",
        'INFOPLIST_KEY_LSApplicationCategoryType = "public.app-category.education";',
        "INFOPLIST_KEY_UIApplicationSceneManifest_Generation = YES;",
        "INFOPLIST_KEY_UIApplicationSupportsIndirectInputEvents = YES;",
        "INFOPLIST_KEY_UILaunchScreen_Generation = YES;",
        'INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad = "UIInterfaceOrientationPortrait '
        'UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight";',
        'INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone = "UIInterfaceOrientationPortrait '
        'UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight";',
        'LD_RUNPATH_SEARCH_PATHS = (\n\t\t\t\t\t"$(inherited)",\n\t\t\t\t\t"@executable_path/Frameworks",\n\t\t\t\t);',
        'PRODUCT_NAME = "$(TARGET_NAME)";',
        'SUPPORTED_PLATFORMS = "iphoneos iphonesimulator";',
        "SUPPORTS_MACCATALYST = NO;",
        "SWIFT_EMIT_LOC_STRINGS = NO;",
        'TARGETED_DEVICE_FAMILY = "1,2";',
    ]
    return build_config(I["app" + name.lower()], name, lines, base=I["cfg" + name.lower()], base_name=f"{name}.xcconfig")


def test_config(name):
    lines = [
        'BUNDLE_LOADER = "$(TEST_HOST)";',
        "CODE_SIGN_STYLE = Automatic;",
        "GENERATE_INFOPLIST_FILE = YES;",
        "PRODUCT_BUNDLE_IDENTIFIER = ro.genmed.app.tests;",
        'PRODUCT_NAME = "$(TARGET_NAME)";',
        'SUPPORTED_PLATFORMS = "iphoneos iphonesimulator";',
        "SWIFT_EMIT_LOC_STRINGS = NO;",
        'TARGETED_DEVICE_FAMILY = "1,2";',
        f'TEST_HOST = "$(BUILT_PRODUCTS_DIR)/{NAME}.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/{NAME}";',
    ]
    return build_config(I["test" + name.lower()], name, lines)


def build_config(ident, name, lines, base=None, base_name=None):
    out = f"\t\t{ident} /* {name} */ = {{\n\t\t\tisa = XCBuildConfiguration;\n"
    if base:
        out += f"\t\t\tbaseConfigurationReference = {base} /* {base_name} */;\n"
    out += "\t\t\tbuildSettings = {\n" + "".join(f"\t\t\t\t{l}\n" for l in sorted(lines)) + "\t\t\t};\n"
    return out + f"\t\t\tname = {name};\n\t\t}};\n"


def config_list(key, label, prefix):
    items = "".join(f"\t\t\t\t{I[prefix + c.lower()]} /* {c} */,\n" for c in CONFIGS)
    return (f"\t\t{I[key]} /* Build configuration list for {label} */ = {{\n\t\t\tisa = XCConfigurationList;\n"
            f"\t\t\tbuildConfigurations = (\n{items}\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n"
            f"\t\t\tdefaultConfigurationName = Release;\n\t\t}};\n")


def phase(ident, kind, label):
    return (f"\t\t{ident} /* {label} */ = {{\n\t\t\tisa = {kind};\n\t\t\tbuildActionMask = 2147483647;\n"
            f"\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n")


def target(key, name, phases, deps, sync, product, ptype, clist):
    ph = "".join(f"\t\t\t\t{I[p]} /* {l} */,\n" for p, l in phases)
    dp = "".join(f"\t\t\t\t{I[d]} /* PBXTargetDependency */,\n" for d in deps)
    return (f"\t\t{I[key]} /* {name} */ = {{\n\t\t\tisa = PBXNativeTarget;\n"
            f"\t\t\tbuildConfigurationList = {I[clist]} /* Build configuration list for PBXNativeTarget \"{name}\" */;\n"
            f"\t\t\tbuildPhases = (\n{ph}\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n{dp}\t\t\t);\n"
            f"\t\t\tfileSystemSynchronizedGroups = (\n\t\t\t\t{I[sync]} /* {name} */,\n\t\t\t);\n"
            f"\t\t\tname = {name};\n\t\t\tproductName = {name};\n\t\t\tproductReference = {I[product]};\n"
            f"\t\t\tproductType = \"{ptype}\";\n\t\t}};\n")


def pbxproj():
    o = ["// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 77;\n\tobjects = {\n\n"]
    o.append("/* Begin PBXContainerItemProxy section */\n")
    o.append(f"\t\t{I['proxy']} /* PBXContainerItemProxy */ = {{\n\t\t\tisa = PBXContainerItemProxy;\n"
             f"\t\t\tcontainerPortal = {I['project']} /* Project object */;\n\t\t\tproxyType = 1;\n"
             f"\t\t\tremoteGlobalIDString = {I['apptarget']};\n\t\t\tremoteInfo = {NAME};\n\t\t}};\n")
    o.append("/* End PBXContainerItemProxy section */\n\n/* Begin PBXFileReference section */\n")
    o.append(f"\t\t{I['appref']} /* {NAME}.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; "
             f"includeInIndex = 0; path = {NAME}.app; sourceTree = BUILT_PRODUCTS_DIR; }};\n")
    o.append(f"\t\t{I['testref']} /* {TESTS}.xctest */ = {{isa = PBXFileReference; explicitFileType = wrapper.cfbundle; "
             f"includeInIndex = 0; path = {TESTS}.xctest; sourceTree = BUILT_PRODUCTS_DIR; }};\n")
    for key, fname, ftype in [("cfgshared", "Shared.xcconfig", "text.xcconfig"), ("cfgdebug", "Debug.xcconfig", "text.xcconfig"),
                              ("cfgstaging", "Staging.xcconfig", "text.xcconfig"), ("cfgrelease", "Release.xcconfig", "text.xcconfig"),
                              ("infoplist", "Info.plist", "text.plist.xml")]:
        o.append(f"\t\t{I[key]} /* {fname} */ = {{isa = PBXFileReference; lastKnownFileType = {ftype}; path = {fname}; "
                 f"sourceTree = \"<group>\"; }};\n")
    o.append("/* End PBXFileReference section */\n\n/* Begin PBXFileSystemSynchronizedRootGroup section */\n")
    for key, path in [("appsync", NAME), ("testsync", TESTS)]:
        o.append(f"\t\t{I[key]} /* {path} */ = {{\n\t\t\tisa = PBXFileSystemSynchronizedRootGroup;\n\t\t\tpath = {path};\n"
                 f"\t\t\tsourceTree = \"<group>\";\n\t\t}};\n")
    o.append("/* End PBXFileSystemSynchronizedRootGroup section */\n\n/* Begin PBXFrameworksBuildPhase section */\n")
    o.append(phase(I["appframeworks"], "PBXFrameworksBuildPhase", "Frameworks"))
    o.append(phase(I["testframeworks"], "PBXFrameworksBuildPhase", "Frameworks"))
    o.append("/* End PBXFrameworksBuildPhase section */\n\n/* Begin PBXGroup section */\n")
    o.append(f"\t\t{I['maingroup']} = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n\t\t\t\t{I['appsync']} /* {NAME} */,\n"
             f"\t\t\t\t{I['testsync']} /* {TESTS} */,\n\t\t\t\t{I['configgroup']} /* Config */,\n"
             f"\t\t\t\t{I['products']} /* Products */,\n\t\t\t);\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n")
    o.append(f"\t\t{I['products']} /* Products */ = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n"
             f"\t\t\t\t{I['appref']} /* {NAME}.app */,\n\t\t\t\t{I['testref']} /* {TESTS}.xctest */,\n\t\t\t);\n"
             f"\t\t\tname = Products;\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n")
    children = "".join(f"\t\t\t\t{I[k]} /* {n} */,\n" for k, n in [("cfgshared", "Shared.xcconfig"), ("cfgdebug", "Debug.xcconfig"),
                                                                   ("cfgstaging", "Staging.xcconfig"), ("cfgrelease", "Release.xcconfig"),
                                                                   ("infoplist", "Info.plist")])
    o.append(f"\t\t{I['configgroup']} /* Config */ = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n{children}\t\t\t);\n"
             f"\t\t\tpath = Config;\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n")
    o.append("/* End PBXGroup section */\n\n/* Begin PBXNativeTarget section */\n")
    o.append(target("apptarget", NAME, [("appsources", "Sources"), ("appframeworks", "Frameworks"), ("appresources", "Resources")],
                    [], "appsync", "appref", "com.apple.product-type.application", "applist"))
    o.append(target("testtarget", TESTS, [("testsources", "Sources"), ("testframeworks", "Frameworks"), ("testresources", "Resources")],
                    ["dependency"], "testsync", "testref", "com.apple.product-type.bundle.unit-test", "testlist"))
    o.append("/* End PBXNativeTarget section */\n\n/* Begin PBXProject section */\n")
    o.append(f"\t\t{I['project']} /* Project object */ = {{\n\t\t\tisa = PBXProject;\n\t\t\tattributes = {{\n"
             f"\t\t\t\tBuildIndependentTargetsInParallel = 1;\n\t\t\t\tLastSwiftUpdateCheck = 2700;\n\t\t\t\tLastUpgradeCheck = 2700;\n"
             f"\t\t\t\tTargetAttributes = {{\n\t\t\t\t\t{I['apptarget']} = {{\n\t\t\t\t\t\tCreatedOnToolsVersion = 27.3;\n\t\t\t\t\t}};\n"
             f"\t\t\t\t\t{I['testtarget']} = {{\n\t\t\t\t\t\tCreatedOnToolsVersion = 27.3;\n\t\t\t\t\t\tTestTargetID = {I['apptarget']};\n"
             f"\t\t\t\t\t}};\n\t\t\t\t}};\n\t\t\t}};\n"
             f"\t\t\tbuildConfigurationList = {I['projlist']} /* Build configuration list for PBXProject \"{NAME}\" */;\n"
             f"\t\t\tdevelopmentRegion = ro;\n\t\t\thasScannedForEncodings = 0;\n\t\t\tknownRegions = (\n\t\t\t\tro,\n\t\t\t\tBase,\n\t\t\t);\n"
             f"\t\t\tmainGroup = {I['maingroup']};\n\t\t\tminimizedProjectReferenceProxies = 1;\n\t\t\tpreferredProjectObjectVersion = 77;\n"
             f"\t\t\tproductRefGroup = {I['products']} /* Products */;\n\t\t\tprojectDirPath = \"\";\n\t\t\tprojectRoot = \"\";\n"
             f"\t\t\ttargets = (\n\t\t\t\t{I['apptarget']} /* {NAME} */,\n\t\t\t\t{I['testtarget']} /* {TESTS} */,\n\t\t\t);\n\t\t}};\n")
    o.append("/* End PBXProject section */\n\n/* Begin PBXResourcesBuildPhase section */\n")
    o.append(phase(I["appresources"], "PBXResourcesBuildPhase", "Resources"))
    o.append(phase(I["testresources"], "PBXResourcesBuildPhase", "Resources"))
    o.append("/* End PBXResourcesBuildPhase section */\n\n/* Begin PBXSourcesBuildPhase section */\n")
    o.append(phase(I["appsources"], "PBXSourcesBuildPhase", "Sources"))
    o.append(phase(I["testsources"], "PBXSourcesBuildPhase", "Sources"))
    o.append("/* End PBXSourcesBuildPhase section */\n\n/* Begin PBXTargetDependency section */\n")
    o.append(f"\t\t{I['dependency']} /* PBXTargetDependency */ = {{\n\t\t\tisa = PBXTargetDependency;\n"
             f"\t\t\ttarget = {I['apptarget']} /* {NAME} */;\n\t\t\ttargetProxy = {I['proxy']} /* PBXContainerItemProxy */;\n\t\t}};\n")
    o.append("/* End PBXTargetDependency section */\n\n/* Begin XCBuildConfiguration section */\n")
    o += [project_config(c) for c in CONFIGS] + [app_config(c) for c in CONFIGS] + [test_config(c) for c in CONFIGS]
    o.append("/* End XCBuildConfiguration section */\n\n/* Begin XCConfigurationList section */\n")
    o.append(config_list("projlist", f'PBXProject "{NAME}"', "proj"))
    o.append(config_list("applist", f'PBXNativeTarget "{NAME}"', "app"))
    o.append(config_list("testlist", f'PBXNativeTarget "{TESTS}"', "test"))
    o.append(f"/* End XCConfigurationList section */\n\t}};\n\trootObject = {I['project']} /* Project object */;\n}}\n")
    return "".join(o)


def ref(blueprint, buildable, name):
    return (f'<BuildableReference BuildableIdentifier = "primary" BlueprintIdentifier = "{blueprint}" '
            f'BuildableName = "{buildable}" BlueprintName = "{name}" ReferencedContainer = "container:{NAME}.xcodeproj"/>')


def scheme():
    app = ref(I["apptarget"], f"{NAME}.app", NAME)
    tests = ref(I["testtarget"], f"{TESTS}.xctest", TESTS)
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion = "2700" version = "1.7">
   <BuildAction parallelizeBuildables = "YES" buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry buildForTesting = "YES" buildForRunning = "YES" buildForProfiling = "YES" buildForArchiving = "YES" buildForAnalyzing = "YES">
            {app}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction buildConfiguration = "Debug" selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv = "YES">
      <Testables>
         <TestableReference skipped = "NO" parallelizable = "YES">
            {tests}
         </TestableReference>
      </Testables>
   </TestAction>
   <LaunchAction buildConfiguration = "Debug" selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle = "0" useCustomWorkingDirectory = "NO" ignoresPersistentStateOnLaunch = "NO" debugDocumentVersioning = "YES" debugServiceExtension = "internal" allowLocationSimulation = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {app}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction buildConfiguration = "Release" shouldUseLaunchSchemeArgsEnv = "YES" savedToolIdentifier = "" useCustomWorkingDirectory = "NO" debugDocumentVersioning = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {app}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction buildConfiguration = "Debug"/>
   <ArchiveAction buildConfiguration = "Release" revealArchiveInOrganizer = "YES"/>
</Scheme>
"""


def main():
    proj = ROOT / f"{NAME}.xcodeproj"
    (proj / "xcshareddata" / "xcschemes").mkdir(parents=True, exist_ok=True)
    (proj / "project.pbxproj").write_text(pbxproj())
    (proj / "xcshareddata" / "xcschemes" / f"{NAME}.xcscheme").write_text(scheme())
    print("wrote", proj)


if __name__ == "__main__":
    main()
