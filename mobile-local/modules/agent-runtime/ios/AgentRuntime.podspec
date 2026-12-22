Pod::Spec.new do |s|
  s.name = 'AgentRuntime'
  s.version = '0.1.0'
  s.summary = 'In-process Node.js runtime for H Agent Local'
  s.author = 'H Agent'
  s.homepage = 'https://github.com/digidem/nodejs-mobile'
  s.license = 'MIT'
  s.source = { :path => '.' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.{h,m,swift}'
  s.resources = ['vendor/runtime.cjs']
  s.vendored_frameworks = 'vendor/NodeMobile.xcframework'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
