package expo.modules.mireluneplayback

import android.media.audiofx.Equalizer
import android.os.Handler
import android.os.Looper
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.sharedobjects.SharedRef
import kotlin.math.ln
import kotlin.math.roundToInt

@UnstableApi
class MirelunePlaybackModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var player: ExoPlayer? = null
  private var equalizer: Equalizer? = null
  private var session = 0
  private var levels = emptyList<Double>()
  private val pause = Runnable { player?.pause() }
  private val listener = object : Player.Listener {
    override fun onAudioSessionIdChanged(audioSessionId: Int) {
      if (audioSessionId != session) applyLevels(audioSessionId)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("MirelunePlayback")

    AsyncFunction("setEqualizer") { playlist: SharedRef<ExoPlayer>, gains: List<Double> ->
      attach(playlist.ref)
      require(gains.size == 5)
      levels = gains
      applyLevels(playlist.ref.audioSessionId)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setSleepTimer") { playlist: SharedRef<ExoPlayer>, deadline: Double ->
      attach(playlist.ref)
      handler.removeCallbacks(pause)
      if (deadline > 0) {
        handler.postDelayed(pause, (deadline.toLong() - System.currentTimeMillis()).coerceAtLeast(0L))
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("detach") { detachPlayer() }.runOnQueue(Queues.MAIN)
    OnDestroy { handler.post { detachPlayer() } }
  }

  private fun attach(next: ExoPlayer) {
    if (player === next) return
    detachPlayer()
    player = next
    next.addListener(listener)
  }

  private fun detachPlayer() {
    handler.removeCallbacks(pause)
    player?.removeListener(listener)
    player = null
    levels = emptyList()
    releaseEffect()
  }

  private fun releaseEffect() {
    equalizer?.release()
    equalizer = null
    session = 0
  }

  private fun applyLevels(id: Int): Boolean {
    if (session != id || levels.all { it == 0.0 }) releaseEffect()
    // ExoPlayer can assign a session only after preparation. Never affect session 0.
    if (id <= 0 || levels.all { it == 0.0 }) return true
    return try {
      val eq = equalizer ?: Equalizer(0, id).also { equalizer = it }
      session = id
      val range = eq.bandLevelRange
      val count = eq.numberOfBands.toInt()
      check(count > 0 && eq.hasControl())
      for (i in 0 until count) {
        val band = i.toShort()
        // Device implementations vary. Interpolate our five controls on a log frequency scale.
        val hz = eq.getCenterFreq(band) / 1000.0
        val position = (ln(hz.coerceAtLeast(60.0) / 60) / ln(4.0)).coerceIn(0.0, 4.0)
        val lower = position.toInt().coerceAtMost(3)
        val gain = levels[lower] + (levels[lower + 1] - levels[lower]) * (position - lower)
        val millibels = (gain * 100).roundToInt().coerceIn(range[0].toInt(), range[1].toInt())
        eq.setBandLevel(band, millibels.toShort())
      }
      eq.setEnabled(true)
      eq.enabled
    } catch (_: RuntimeException) {
      releaseEffect()
      false
    }
  }
}
