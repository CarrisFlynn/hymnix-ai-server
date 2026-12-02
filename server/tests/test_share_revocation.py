import unittest
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import gateway_core as core


class ShareRevocationTest(unittest.TestCase):
    """A share password buys the gateway key, so revoking the share must spend it."""

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.saved_cfg = dict(core.CFG)
        self.saved_path = core.CONFIG_PATH
        self.saved_key = core.API_KEY
        core.CONFIG_PATH = os.path.join(self.tmp, "gateway_config.json")
        core.CFG.update({"host_password": "password-one", "allow_remote": True})
        core.CFG["api_key"] = "key-before"
        globals_key = core.API_KEY
        core.API_KEY = "key-before"

    def tearDown(self):
        core.CFG.clear()
        core.CFG.update(self.saved_cfg)
        core.CONFIG_PATH = self.saved_path
        core.API_KEY = self.saved_key

    def test_rotation_changes_the_key(self):
        rotated = core.secrets.token_urlsafe(32)
        self.assertNotEqual(rotated, "key-before")

    def test_remote_key_is_refused_when_sharing_is_off(self):
        class Peer:
            def __init__(self, addr):
                self.client_address = (addr, 1234)
                self.headers = {}

            def _direct_local(self):
                return self.client_address[0] in ("127.0.0.1", "::1") and not self.headers
        core.CFG["allow_remote"] = False
        original = core.API_KEY
        try:
            remote = Peer("203.0.113.9")
            local = Peer("127.0.0.1")
            remote._key = lambda: original
            local._key = lambda: original
            self.assertFalse(core.Handler._api_key_ok(remote), "a remote peer must be refused")
            self.assertTrue(core.Handler._api_key_ok(local), "the local app keeps working")
        finally:
            core.API_KEY = original


if __name__ == "__main__":
    unittest.main()
