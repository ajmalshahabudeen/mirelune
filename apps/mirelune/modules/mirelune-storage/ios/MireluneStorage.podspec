Pod::Spec.new do |s|
  s.name = 'MireluneStorage'
  s.version = '1.0.0'
  s.summary = 'Save Mirelune songs to the Files app.'
  s.author = 'Mirelune'
  s.homepage = 'https://expo.dev'
  s.license = 'Private'
  s.platforms = { :ios => '16.4' }
  s.source = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.swift_version = '5.9'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
