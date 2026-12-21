import unittest
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from bot.notifications import is_quiet_now,next_quiet_end

class QuietHoursTests(unittest.TestCase):
    def test_overnight_window_after_start(self):
        now=datetime(2026,12,22,22,30,tzinfo=ZoneInfo("Europe/Paris"))
        self.assertTrue(is_quiet_now(now,"Europe/Paris","22:00","08:00"))
        self.assertEqual(next_quiet_end(now,"Europe/Paris","22:00","08:00"),
                         datetime(2026,12,23,7,0,tzinfo=timezone.utc))
    def test_overnight_window_before_end(self):
        now=datetime(2026,12,22,7,30,tzinfo=ZoneInfo("Europe/Paris"))
        self.assertTrue(is_quiet_now(now,"Europe/Paris","22:00","08:00"))
        self.assertEqual(next_quiet_end(now,"Europe/Paris","22:00","08:00"),
                         datetime(2026,12,22,7,0,tzinfo=timezone.utc))
    def test_quiet_end_is_exclusive(self):
        now=datetime(2026,12,22,8,0,tzinfo=ZoneInfo("Europe/Paris"))
        self.assertFalse(is_quiet_now(now,"Europe/Paris","22:00","08:00"))
    def test_same_start_and_end_disables_quiet_hours(self):
        now=datetime(2026,12,22,23,0,tzinfo=ZoneInfo("Europe/Paris"))
        self.assertFalse(is_quiet_now(now,"Europe/Paris","08:00","08:00"))
    def test_daylight_saving_transition_uses_local_zone(self):
        now=datetime(2026,3,29,1,30,tzinfo=ZoneInfo("Europe/Paris"))
        self.assertTrue(is_quiet_now(now,"Europe/Paris","22:00","08:00"))
        self.assertEqual(next_quiet_end(now,"Europe/Paris","22:00","08:00"),
                         datetime(2026,3,29,6,0,tzinfo=timezone.utc))

if __name__=="__main__": unittest.main()
