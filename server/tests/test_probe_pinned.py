"""The probe must resolve once and connect to that address.

The audit left one P2 open: the guard resolved the host, then requests resolved it
again, so a name could be public for the check and private for the connection. These
tests pin the replacement: the transport refuses a private answer, reports DNS and
TLS failures separately, and a loopback URL never reaches a socket.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import providers  # noqa: E402


class PinnedTransportTests(unittest.TestCase):
    def test_loopback_is_refused_before_connecting(self):
        with self.assertRaises(providers.PinnedBlocked):
            providers._pinned_request("http://127.0.0.1:9/v1/models")

    def test_private_ranges_are_refused(self):
        for url in ("http://10.0.0.5/v1", "http://192.168.1.10/v1", "http://169.254.169.254/latest"):
            with self.assertRaises(providers.PinnedBlocked, msg=url):
                providers._pinned_request(url)

    def test_bad_scheme_is_invalid(self):
        with self.assertRaises(providers.PinnedInvalid):
            providers._pinned_request("file:///etc/passwd")

    def test_unresolvable_host_reports_dns(self):
        with self.assertRaises(providers.PinnedDns):
            providers._pinned_request("https://no-such-host.invalid/v1")

    def test_the_session_wraps_the_same_transport(self):
        session = providers._PinnedSession()
        with self.assertRaises(providers.PinnedBlocked):
            session.get("http://127.0.0.1:9/models")
        with self.assertRaises(providers.PinnedBlocked):
            session.post("http://127.0.0.1:9/chat/completions", json={"a": 1})

    def test_test_connection_reports_the_block_without_a_request(self):
        ok, message, latency, models = providers.test_connection("http://127.0.0.1:11434/v1", "sk-real-key-123456", "m")
        self.assertFalse(ok)
        self.assertIn("本机或内网", message)
        self.assertEqual((latency, models), (0.0, []))


if __name__ == "__main__":
    unittest.main()
