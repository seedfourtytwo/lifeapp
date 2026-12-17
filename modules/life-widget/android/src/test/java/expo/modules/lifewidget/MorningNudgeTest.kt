package expo.modules.lifewidget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDateTime

class MorningNudgeTest {
  private val nine = 9 * 60
  private fun at(text: String) = LocalDateTime.parse(text)

  @Test
  fun looksOnceFromTheSetTime() {
    assertFalse(NudgeRules.isTime(nine, at("2026-12-17T08:59"), null))
    assertTrue(NudgeRules.isTime(nine, at("2026-12-17T09:00"), "2026-12-16"))
    assertFalse(NudgeRules.isTime(nine, at("2026-12-17T09:20"), "2026-12-17"))
  }

  @Test
  fun aLateAlarmStillCountsButNotAtNoon() {
    assertTrue(NudgeRules.isTime(nine, at("2026-12-17T11:59"), null))
    assertFalse(NudgeRules.isTime(nine, at("2026-12-17T12:00"), null))
  }

  @Test
  fun switchingItOnAfterItsTimeWaitsForTomorrow() {
    val now = at("2026-12-17T11:00")
    assertFalse(NudgeRules.isTime(nine, now, NudgeRules.handledAfterSetting(nine, now)))
  }

  @Test
  fun movingItToLaterTodayStillLooksToday() {
    // Switched on at 12:23 for 09:00, which marks today, then moved to 12:27.
    val handled = NudgeRules.handledAfterSetting(12 * 60 + 27, at("2026-12-17T12:24"))
    assertTrue(NudgeRules.isTime(12 * 60 + 27, at("2026-12-17T12:29"), handled))
  }

  @Test
  fun nextIsTodayUntilTheTimeHasCome() {
    assertEquals(at("2026-12-17T09:00"), NudgeRules.nextAt(nine, at("2026-12-17T06:00")))
    assertEquals(at("2026-12-18T09:00"), NudgeRules.nextAt(nine, at("2026-12-17T09:00")))
  }
}
