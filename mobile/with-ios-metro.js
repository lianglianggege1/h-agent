const { withAppDelegate, withXcodeProject } = require('expo/config-plugins');

// Xcode starts from the Home Screen without Expo CLI's port argument.
function configureDelegate(source) {
  if (source.includes('RCT_jsLocation')) return source;
  const start = '    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")';
  if (!source.includes(start)) throw Error('无法定位 iOS 调试包入口');
  return source.replace(start, `    let host = Bundle.main.url(forResource: "ip", withExtension: "txt")
      .flatMap { try? String(contentsOf: $0, encoding: .utf8) }?
      .trimmingCharacters(in: .whitespacesAndNewlines) ?? "localhost"
    UserDefaults.standard.register(defaults: ["RCT_jsLocation": host + ":8085"])
${start}
      ?? Bundle.main.url(forResource: "main", withExtension: "jsbundle")`);
}

// Keep an embedded JS bundle on physical devices when Metro is unavailable.
function configureBuild(script) {
  return script.replace('export SKIP_BUNDLING=1', 'if [[ $PLATFORM_NAME == iphonesimulator ]]; then export SKIP_BUNDLING=1; fi');
}

module.exports = function withIosMetro(config) {
  withAppDelegate(config, mod => {
    mod.modResults.contents = configureDelegate(mod.modResults.contents);
    return mod;
  });
  return withXcodeProject(config, mod => {
    const phases = mod.modResults.hash.project.objects.PBXShellScriptBuildPhase;
    for (const phase of Object.values(phases)) {
      if (phase.shellScript?.includes('react-native-xcode.sh')) phase.shellScript = configureBuild(phase.shellScript);
    }
    return mod;
  });
};
module.exports.configureDelegate = configureDelegate;
module.exports.configureBuild = configureBuild;
