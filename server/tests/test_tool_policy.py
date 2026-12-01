# -*- coding: utf-8 -*-
"""The tool policy decides whether a call is read, write or exec.

lsp.rename writes files, so the workspace policy must allow it (the approval queue
then decides); before this it was classified as exec and refused outright, which the
desktop's agent-gates test caught as a tool the model is offered but cannot use.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from gateway_core import _tool_class, _tool_policy_allows


class ToolClassification(unittest.TestCase):
    def test_lsp_rename_is_a_write_not_an_exec(self):
        self.assertEqual(_tool_class("lsp.rename"), "write")

    def test_the_workspace_policy_allows_it(self):
        allowed, reason = _tool_policy_allows("workspace", "lsp.rename")
        self.assertTrue(allowed, reason)

    def test_the_read_policy_still_refuses_it(self):
        allowed, reason = _tool_policy_allows("read", "lsp.rename")
        self.assertFalse(allowed)
        self.assertEqual(reason, "read_only")

    def test_access_request_is_a_write_not_an_exec(self):
        # It changes what this session may reach, and the desktop asks the user
        # before the call is made; the gateway only has to let it reach that card.
        self.assertEqual(_tool_class("access.request"), "write")
        allowed, reason = _tool_policy_allows("workspace", "access.request")
        self.assertTrue(allowed, reason)
        allowed, reason = _tool_policy_allows("read", "access.request")
        self.assertFalse(allowed)
        self.assertEqual(reason, "read_only")

    def test_mcp_reload_is_a_write_not_an_exec(self):
        # Reloading spawns the servers named in mcp.json; it is a machine change, so
        # the workspace policy lets it through and the read policy still refuses it.
        self.assertEqual(_tool_class("mcp.reload"), "write")
        allowed, reason = _tool_policy_allows("workspace", "mcp.reload")
        self.assertTrue(allowed, reason)
        allowed, reason = _tool_policy_allows("read", "mcp.reload")
        self.assertFalse(allowed)
        self.assertEqual(reason, "read_only")

    def test_an_unknown_tool_is_still_exec(self):
        self.assertEqual(_tool_class("something.unheard.of"), "exec")
        allowed, reason = _tool_policy_allows("workspace", "something.unheard.of")
        self.assertFalse(allowed)
        self.assertEqual(reason, "workspace_only")


if __name__ == "__main__":
    unittest.main()
