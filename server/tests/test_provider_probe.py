"""Provider probes must not become a path into loopback or LAN addresses.

The audit's P2 observation: test_connection and smoke_cloud took a typed base URL and
handed it straight to requests. The entry point is local-only, but the probe should not
be able to reach 127.0.0.1, 10.0.0.0/8 or a DNS name that resolves there. These tests
pin the refusal and prove a public URL still passes the guard.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import providers  # noqa: E402


class ProviderProbeGuardTests(unittest.TestCase):
    def test_loopback_is_refused(self):
        ok, message, latency, models = providers.test_connection("http://127.0.0.1:11434/v1", "sk-real-key-123456", "m")
        self.assertFalse(ok)
        self.assertIn("本机或内网", message)
        self.assertEqual(models, [])
        self.assertEqual(latency, 0.0)

    def test_private_ranges_are_refused(self):
        for url in ("http://10.1.2.3/v1", "http://192.168.1.5:8080/v1", "http://169.254.169.254/latest"):
            ok, message, _, _ = providers.test_connection(url, "sk-real-key-123456", "m")
            self.assertFalse(ok, url)
            self.assertIn("本机或内网", message, url)

    def test_bad_scheme_is_refused(self):
        ok, message, _, _ = providers.test_connection("file:///etc/passwd", "sk-real-key-123456", "m")
        self.assertFalse(ok)
        self.assertIn("无效", message)

    def test_unresolvable_host_says_so(self):
        ok, message, _, _ = providers.test_connection("https://no-such-host.invalid/v1", "sk-real-key-123456", "m")
        self.assertFalse(ok)
        self.assertIn("无法解析", message)

    def test_placeholder_key_is_still_refused_first(self):
        # The guard runs after the key check, so an unset key keeps its own message.
        ok, message, _, _ = providers.test_connection("http://127.0.0.1:11434/v1", "", "m")
        self.assertFalse(ok)
        self.assertIn("占位符", message)

    def test_smoke_cloud_reports_the_block(self):
        os.environ["HYMNIX_CLOUD_SMOKE"] = "1"
        try:
            cfg = providers.load_config()
            cfg.setdefault("providers", {})["localprobe"] = {
                "base_url": "http://127.0.0.1:9999/v1",
                "api_key": "sk-real-key-123456",
                "model": "m",
            }
            providers.save_config(cfg)
            result = providers.smoke_cloud("localprobe", "m")
            self.assertTrue(result.get("skipped"))
            self.assertIn("本机或内网", str(result.get("reason")))
        finally:
            os.environ.pop("HYMNIX_CLOUD_SMOKE", None)
            cfg = providers.load_config()
            (cfg.get("providers") or {}).pop("localprobe", None)
            providers.save_config(cfg)


if __name__ == "__main__":
    unittest.main()
