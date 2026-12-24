#import "MireluneEqualizer.h"
#import <MediaToolbox/MediaToolbox.h>
#import <math.h>

enum { Bands = 5, MaxChannels = 8 };

typedef struct {
  double b0, b1, b2, a1, a2;
  double z1[MaxChannels], z2[MaxChannels];
} Filter;

typedef struct {
  double gains[Bands];
  Filter filters[Bands];
  float preamp;
  bool supported;
} Equalizer;

static void initialize(MTAudioProcessingTapRef tap, void *info, void **storage) {
  *storage = info;
}

static void finalize(MTAudioProcessingTapRef tap) {
  free(MTAudioProcessingTapGetStorage(tap));
}

static void prepare(MTAudioProcessingTapRef tap, CMItemCount frames,
                    const AudioStreamBasicDescription *format) {
  Equalizer *eq = MTAudioProcessingTapGetStorage(tap);
  eq->supported = format->mFormatID == kAudioFormatLinearPCM &&
    (format->mFormatFlags & kAudioFormatFlagIsFloat) && format->mBitsPerChannel == 32 &&
    format->mChannelsPerFrame <= MaxChannels && format->mSampleRate > 0;
  if (!eq->supported) return;

  // Two octaves per band. Compute the peaking biquads once, outside the render callback.
  double headroom = 0;
  for (int band = 0; band < Bands; band++) {
    double frequency = 60 * pow(4, band);
    double gain = eq->gains[band];
    Filter *f = &eq->filters[band];
    *f = (Filter){ .b0 = 1 };
    if (frequency >= format->mSampleRate / 2 || gain == 0) continue;
    headroom = fmax(headroom, gain);
    double w = 2 * M_PI * frequency / format->mSampleRate;
    double a = pow(10, gain / 40);
    double alpha = sin(w) * 0.75;
    double a0 = 1 + alpha / a;
    f->b0 = (1 + alpha * a) / a0;
    f->b1 = f->a1 = -2 * cos(w) / a0;
    f->b2 = (1 - alpha * a) / a0;
    f->a2 = (1 - alpha / a) / a0;
  }
  eq->preamp = pow(10, -headroom / 20);
}

static void process(MTAudioProcessingTapRef tap, CMItemCount frames, MTAudioProcessingTapFlags flags,
                    AudioBufferList *buffers, CMItemCount *produced, MTAudioProcessingTapFlags *outFlags) {
  if (MTAudioProcessingTapGetSourceAudio(tap, frames, buffers, outFlags, NULL, produced) != noErr) {
    *produced = 0;
    return;
  }
  Equalizer *eq = MTAudioProcessingTapGetStorage(tap);
  if (!eq->supported) return;
  UInt32 firstChannel = 0;
  for (UInt32 i = 0; i < buffers->mNumberBuffers; i++) {
    AudioBuffer buffer = buffers->mBuffers[i];
    float *samples = buffer.mData;
    if (!samples || firstChannel + buffer.mNumberChannels > MaxChannels) return;
    for (CMItemCount n = 0; n < *produced; n++) {
      for (UInt32 c = 0; c < buffer.mNumberChannels; c++) {
        UInt32 channel = firstChannel + c;
        double x = *samples * eq->preamp;
        for (int band = 0; band < Bands; band++) {
          Filter *f = &eq->filters[band];
          double y = f->b0 * x + f->z1[channel];
          f->z1[channel] = f->b1 * x + f->z2[channel] - f->a1 * y;
          f->z2[channel] = f->b2 * x - f->a2 * y;
          x = y;
        }
        *samples++ = fmin(1, fmax(-1, x));
      }
    }
    firstChannel += buffer.mNumberChannels;
  }
}

AVAudioMix *MLCreateEqualizerMix(AVAssetTrack *track, NSArray<NSNumber *> *gains) {
  if (gains.count != Bands) return nil;
  Equalizer *eq = calloc(1, sizeof(Equalizer));
  if (!eq) return nil;
  for (int band = 0; band < Bands; band++) eq->gains[band] = gains[band].doubleValue;
  MTAudioProcessingTapCallbacks callbacks = {
    kMTAudioProcessingTapCallbacksVersion_0, eq, initialize, finalize, prepare, NULL, process
  };
  MTAudioProcessingTapRef tap = NULL;
  if (MTAudioProcessingTapCreate(NULL, &callbacks, kMTAudioProcessingTapCreationFlag_PostEffects, &tap) != noErr) {
    free(eq);
    return nil;
  }
  AVMutableAudioMixInputParameters *input = [AVMutableAudioMixInputParameters audioMixInputParametersWithTrack:track];
  input.audioTapProcessor = tap;
  CFRelease(tap);
  AVMutableAudioMix *mix = [AVMutableAudioMix audioMix];
  mix.inputParameters = @[input];
  return mix;
}
