// Newer iOS kills an app that never adopts the UIScene lifecycle, right after the splash
// (UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption). Expo SDK 54 has no Scene
// support, so this adds it: the scene manifest in Info.plist, a SceneDelegate that owns the
// window and starts React Native, and the AppDelegate hook that hands scenes to it. Save n
// Spend hand-edits the same into its ios/ (docs/SHIPPING.md); as a plugin it survives prebuild.
const fs = require("fs");
const path = require("path");
const { withInfoPlist, withAppDelegate, withXcodeProject, withDangerousMod, IOSConfig } = require("expo/config-plugins");

const SCENE_DELEGATE = `import React
import UIKit

// Written by plugins/withSceneLifecycle.js; ios/ is regenerated, edit the plugin instead.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
    guard let windowScene = scene as? UIWindowScene,
          let appDelegate = UIApplication.shared.delegate as? AppDelegate,
          let factory = appDelegate.reactNativeFactory else {
      return
    }

    let window = UIWindow(windowScene: windowScene)
    factory.startReactNative(withModuleName: "main", in: window, launchOptions: nil)
    self.window = window
    if let url = connectionOptions.urlContexts.first?.url {
      RCTLinkingManager.application(UIApplication.shared, open: url, options: [:])
    }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let url = URLContexts.first?.url else { return }
    RCTLinkingManager.application(UIApplication.shared, open: url, options: [:])
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }
}
`;

const WINDOW_START = /\n#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n\s*factory\.startReactNative\([\s\S]*?\)\n#endif\n/;

const SCENE_HOOK = `  // Scenes go to SceneDelegate, which owns the window (plugins/withSceneLifecycle.js).
  public func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let configuration = UISceneConfiguration(name: nil, sessionRole: connectingSceneSession.role)
    configuration.delegateClass = SceneDelegate.self
    return configuration
  }

  // Linking API`;

const withSceneManifest = (config) =>
  withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          { UISceneConfigurationName: "Default Configuration", UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).SceneDelegate" },
        ],
      },
    };
    return cfg;
  });

const withSceneAppDelegate = (config) =>
  withAppDelegate(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (src.includes("configurationForConnecting")) return cfg;
    if (!WINDOW_START.test(src) || !src.includes("  // Linking API")) {
      throw new Error("withSceneLifecycle: AppDelegate.swift no longer matches the Expo SDK 54 template; update the plugin");
    }
    src = src.replace(WINDOW_START, "\n");
    src = src.replace("  // Linking API", SCENE_HOOK);
    cfg.modResults.contents = src;
    return cfg;
  });

const withSceneDelegateFile = (config) =>
  withDangerousMod(config, [
    "ios",
    (cfg) => {
      const dir = path.join(cfg.modRequest.platformProjectRoot, cfg.modRequest.projectName);
      fs.writeFileSync(path.join(dir, "SceneDelegate.swift"), SCENE_DELEGATE);
      return cfg;
    },
  ]);

const withSceneDelegateInProject = (config) =>
  withXcodeProject(config, (cfg) => {
    const name = cfg.modRequest.projectName;
    const filepath = `${name}/SceneDelegate.swift`;
    if (!cfg.modResults.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: name, project: cfg.modResults });
    }
    return cfg;
  });

module.exports = (config) =>
  withSceneDelegateInProject(withSceneDelegateFile(withSceneAppDelegate(withSceneManifest(config))));
