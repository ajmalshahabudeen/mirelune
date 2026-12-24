#import <AVFoundation/AVFoundation.h>

AVAudioMix * _Nullable MLCreateEqualizerMix(AVAssetTrack * _Nonnull track,
                                          NSArray<NSNumber *> * _Nonnull gains);
