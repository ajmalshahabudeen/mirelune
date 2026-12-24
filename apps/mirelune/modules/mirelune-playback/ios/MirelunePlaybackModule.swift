import AVFoundation
import ExpoModulesCore

public final class MirelunePlaybackModule: Module {
  private weak var player: AVQueuePlayer?
  private var observation: NSKeyValueObservation?
  private var timer: DispatchWorkItem?
  private var gains: [Double] = []

  public func definition() -> ModuleDefinition {
    Name("MirelunePlayback")

    AsyncFunction("setEqualizer") { (playlist: SharedRef<AVQueuePlayer>, levels: [Double]) async -> Bool in
      await self.setEqualizer(playlist.ref, levels: levels)
    }

    AsyncFunction("setSleepTimer") { (playlist: SharedRef<AVQueuePlayer>, deadline: Double) in
      self.attach(playlist.ref)
      self.timer?.cancel()
      self.timer = nil
      if deadline > 0 {
        let work = DispatchWorkItem { [weak player = playlist.ref] in player?.pause() }
        self.timer = work
        let delay = max(0, deadline / 1000 - Date().timeIntervalSince1970)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
      }
    }.runOnQueue(.main)

    AsyncFunction("detach") {
      self.detachPlayer()
    }.runOnQueue(.main)
  }

  private func attach(_ next: AVQueuePlayer) {
    guard player !== next else { return }
    detachPlayer()
    player = next
    // AVQueuePlayer replaces items when skipping, looping or rebuilding its queue.
    observation = next.observe(\.currentItem) { [weak self] _, _ in
      Task { @MainActor [weak self] in
        _ = await self?.updateCurrentItem()
      }
    }
  }

  private func detachPlayer() {
    observation?.invalidate()
    observation = nil
    timer?.cancel()
    timer = nil
    player?.currentItem?.audioMix = nil
    player = nil
    gains = []
  }

  @MainActor
  private func setEqualizer(_ next: AVQueuePlayer, levels: [Double]) async -> Bool {
    attach(next)
    gains = levels
    return await updateCurrentItem()
  }

  @MainActor
  private func updateCurrentItem() async -> Bool {
    guard let item = player?.currentItem else { return true }
    let levels = gains
    guard levels.contains(where: { $0 != 0 }) else {
      item.audioMix = nil
      return true
    }
    let tracks = try? await item.asset.loadTracks(withMediaType: .audio)
    guard player?.currentItem === item, levels == gains else { return true }
    guard let track = tracks?.first,
          let mix = MLCreateEqualizerMix(track, levels.map { NSNumber(value: $0) }) else {
      item.audioMix = nil
      return false
    }
    item.audioMix = mix
    return true
  }
}
