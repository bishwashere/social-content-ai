import unittest
from datetime import datetime, timedelta
from post_processing_window import post_processing_window, is_post_within_processing_window


class ProcessingWindowTests(unittest.TestCase):
    def test_boundaries_and_dst(self):
        cases = [
            ('2026-11-27T15:00:00', '2026-11-26T05:00:00'),
            ('2026-11-27T04:59:59', '2026-11-25T05:00:00'),
            ('2026-03-09T16:00:00', '2026-03-08T05:00:00'),
            ('2026-11-02T17:00:00', '2026-11-01T04:00:00'),
            ('2027-01-01T17:00:00', '2026-12-31T05:00:00'),
        ]
        for now_text, cutoff_text in cases:
            with self.subTest(now=now_text):
                now = datetime.fromisoformat(now_text)
                cutoff = datetime.fromisoformat(cutoff_text)
                self.assertEqual(post_processing_window(now), {'$gte': cutoff, '$lte': now})
                self.assertTrue(is_post_within_processing_window(cutoff, now))
                self.assertTrue(is_post_within_processing_window(now, now))
                self.assertFalse(is_post_within_processing_window(cutoff - timedelta(microseconds=1), now))
                self.assertFalse(is_post_within_processing_window(now + timedelta(microseconds=1), now))
                self.assertFalse(is_post_within_processing_window(None, now))

    def test_aware_utc_dates(self):
        now = datetime.fromisoformat('2026-11-27T15:00:00+00:00')
        self.assertTrue(is_post_within_processing_window(datetime.fromisoformat('2026-11-26T00:00:00-05:00'), now))


if __name__ == '__main__':
    unittest.main()
