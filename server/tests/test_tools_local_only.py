import unittest
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import gateway_core as core


class ToolsLocalOnlyTest(unittest.TestCase):
    """Who may ask the host's machine to run a tool.

    The gate has to be stricter than the quota bucket: a forwarded header means the
    request came through a proxy, trusted or not, so it is not the person sitting at
    this machine. 1.5.5 briefly relaxed that to "only a *trusted* identity counts",
    which let a reverse proxy read the workspace.
    """

    class Peer:
        def __init__(self, addr, headers=None):
            self.client_address = (addr, 2000)
            self.headers = dict(headers or {})

        def _proxied(self):
            return core.Handler._proxied(self)

        def _forwarded_identity(self):
            return core.Handler._forwarded_identity(self)

        def _direct_local(self):
            return core.Handler._direct_local(self)

    def setUp(self):
        self.saved = dict(core.CFG)
        core.CFG["tools_local_only"] = True

    def tearDown(self):
        core.CFG.clear()
        core.CFG.update(self.saved)

    def gate(self, addr, headers, trust):
        core.CFG["trust_proxy_headers"] = trust
        return core.Handler._tools_local_only(self.Peer(addr, headers))

    def test_every_forwarded_header_is_refused(self):
        # One list, every header on it: a reverse proxy that adds X-Real-IP or CF-Ray
        # used to slip through while X-Forwarded-For was caught.
        for header in core.FORWARDED_HEADERS:
            with self.subTest(header=header):
                self.assertFalse(self.gate("127.0.0.1", {header: "198.51.100.77"}, False))

    def test_both_checks_agree_on_every_header(self):
        for header in core.FORWARDED_HEADERS:
            with self.subTest(header=header):
                core.CFG["trust_proxy_headers"] = False
                peer = self.Peer("127.0.0.1", {header: "198.51.100.77"})
                self.assertTrue(peer._proxied())
                self.assertFalse(peer._direct_local())
                self.assertFalse(core.Handler._tools_local_only(peer))

    def test_tunnel_on_forwarded_request_is_refused(self):
        self.assertFalse(self.gate("127.0.0.1", {"X-Forwarded-For": "198.51.100.77"}, True))

    def test_direct_app_is_allowed(self):
        self.assertTrue(self.gate("127.0.0.1", {}, True))
        self.assertTrue(self.gate("127.0.0.1", {}, False))

    def test_lan_peer_is_refused(self):
        self.assertFalse(self.gate("192.168.1.50", {}, False))

    def test_identity_still_needs_trust(self):
        core.CFG["trust_proxy_headers"] = False
        self.assertIsNone(self.Peer("127.0.0.1", {"X-Forwarded-For": "198.51.100.77"})._forwarded_identity())
        core.CFG["trust_proxy_headers"] = True
        self.assertEqual(self.Peer("127.0.0.1", {"X-Forwarded-For": "198.51.100.77"})._forwarded_identity(), "198.51.100.77")


if __name__ == "__main__":
    unittest.main()
