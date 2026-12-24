Pod::Spec.new do |s|
  s.name = 'MirelunePlayback'
  s.version = '1.0.0'
  s.summary = 'Playback timer and equalizer for Mirelune.'
  s.author = 'Mirelune'
  s.homepage = 'https://expo.dev'
  s.license = 'MIT'
  s.platforms = { :ios => '16.4' }
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'AVFoundation', 'MediaToolbox'
  s.source_files = '**/*.{h,m,swift}'
  s.swift_version = '5.9'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
