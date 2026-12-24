# -*- coding: utf-8 -*-
"""Regression tests for the gateway audit fixes.

Covers:
  P0-3  loopback-only local trust, reveal/query-key gating, /api/inbox auth+ban
  P1-1  guest chat routed through the host-selected cloud provider; health/tags
  P1-2  OpenAI / Anthropic tool-round and image requests shaped for Ollama
  P1-5  /admin/clients/disconnect bans that IP without breaking other clients
  P1-6  client write failures stop the upstream stream and close the connection
  P2-2  live-editable config values, tool_policy validation, key rotation
  P2-3  tunnel start/stop locking + generation ids
  P2-4  atomic config writes
"""
import copy
import http.client
import io
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

SERVER = Path(__file__).resolve().parents[1]
if str(SERVER) not in sys.path:
    sys.path.insert(0, str(SERVER))
import gateway_core as core


class StubHTTPServer:
    """Local HTTP stub that records every request and delegates the response."""

    def __init__(self, responder):
        self.responder = responder
        self.requests = []
        self.lock = threading.Lock()
        outer = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, fmt, *args):
                pass

            def do_GET(self):
                outer._dispatch(self, "GET", b"")

            def do_POST(self):
                try:
                    length = int(self.headers.get("Content-Length") or 0)
                except ValueError:
                    length = 0
                body = self.rfile.read(length) if length else b""
                outer._dispatch(self, "POST", body)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever,
                                       kwargs={"poll_interval": 0.02}, daemon=True)
        self.thread.start()

    def _dispatch(self, handler, method, body):
        parsed = None
        if body:
            try:
                parsed = json.loads(body.decode("utf-8"))
            except Exception:
                parsed = None
        record = {
            "method": method,
            "path": handler.path,
            "headers": {k.lower(): v for k, v in handler.headers.items()},
            "body": body,
            "json": parsed,
        }
        with self.lock:
            self.requests.append(record)
        try:
            self.responder(handler, record)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            handler.close_connection = True

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)


def send_json(handler, obj, status=200):
    data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Connection", "close")
    handler.end_headers()
    handler.wfile.write(data)
    handler.wfile.flush()
    handler.close_connection = True


def send_sse(handler, chunks, content_type="text/event-stream; charset=utf-8"):
    handler.send_response(200)
    handler.send_header("Content-Type", content_type)
    handler.send_header("Connection", "close")
    handler.end_headers()
    handler.close_connection = True
    for chunk in chunks:
        data = chunk.encode("utf-8") if isinstance(chunk, str) else chunk
        handler.wfile.write(data)
        handler.wfile.flush()


class GatewayCase(unittest.TestCase):
    def setUp(self):
        self._saved = {
            "CFG": copy.deepcopy(core.CFG),
            "CONFIG_PATH": core.CONFIG_PATH,
            "API_KEY": core.API_KEY,
            "ADMIN_KEY": core.ADMIN_KEY,
            "UP_HOST": core.UP_HOST,
            "UP_PORT": core.UP_PORT,
            "BANS": copy.deepcopy(core.BANS),
            "FAILS": copy.deepcopy(core.FAILS),
            "CLIENTS": copy.deepcopy(core.CLIENTS),
            "INBOX": copy.deepcopy(core.INBOX),
            "STATS": copy.deepcopy(core.STATS),
            "HEALTH_CACHE": copy.deepcopy(core.HEALTH_CACHE),
            "TUNNEL_STATE": copy.deepcopy(core.TUNNEL_STATE),
            "TUNNEL_LOG": list(core.TUNNEL_LOG),
            "TUNNEL_FILE": core.TUNNEL_FILE,
            "RUNTIME": copy.deepcopy(core.RUNTIME),
            "_IP_USAGE": copy.deepcopy(core._IP_USAGE),
        }
        self.tmp = tempfile.mkdtemp(prefix="hymnix-test-")
        self.addCleanup(shutil.rmtree, self.tmp, True)
        core.CONFIG_PATH = os.path.join(self.tmp, "gateway_config.json")
        core.CFG.clear()
        core.CFG.update(copy.deepcopy(core.DEFAULT_CONFIG))
        core.CFG.update({
            "listen_host": "127.0.0.1", "listen_port": 11435,
            "upstream_host": "127.0.0.1", "upstream_port": 11434,
            "api_key": "test-api-key", "admin_key": "test-admin-key",
            "host_password": "password-long-enough", "allow_remote": True,
            "chat_source": "local", "cloud_providers": [], "cloud_active": "",
            "tool_policy": "workspace", "max_body_mb": 32, "online_timeout_s": 120,
            "inject_time": False, "enable_note_injection": False,
            "trust_proxy_headers": False, "auto_approve_tools": False,
            "daily_quota_tokens": 0, "billing_enabled": False,
        })
        core.CFG["cloud_api"] = {"base_url": "", "api_key": "", "model": "",
                                 "kind": "openai", "agent_id": "", "max_tokens": 0}
        core.API_KEY = "test-api-key"
        core.ADMIN_KEY = "test-admin-key"
        core.UP_HOST = "127.0.0.1"
        core.UP_PORT = 11434
        core.BANS.clear()
        core.FAILS.clear()
        core.CLIENTS.clear()
        core.INBOX.clear()
        core.STATS.clear()
        core.STATS.update({"requests": 0, "conversations": 0, "errors": 0, "auth_fail": 0,
                           "started_at": "test"})
        core.HEALTH_CACHE["payload"] = None
        core.HEALTH_CACHE["at"] = 0.0
        core.TUNNEL_STATE.clear()
        core.TUNNEL_STATE.update({"proc": None, "state": "off", "url": "", "started_ever": False,
                                  "stopped": False, "log": [], "watchdog": False, "generation": 0})
        core.TUNNEL_LOG.clear()
        core.TUNNEL_FILE = os.path.join(self.tmp, "tunnel_url.txt")
        core.RUNTIME.update({"share_model": "", "billing_enabled": False, "daily_quota_tokens": 0})
        core._IP_USAGE.clear()
        self._patches = [
            mock.patch.object(core, "_save_cfg", lambda: None),
            mock.patch.object(core, "_gpu_snapshot", lambda: {}),
            mock.patch.object(core, "_gpu_metrics", lambda *a, **k: {}),
        ]
        for patch in self._patches:
            patch.start()
        self.addCleanup(self._cleanup)
        self.server = None
        self.port = None

    def _cleanup(self):
        for patch in reversed(self._patches):
            patch.stop()
        if self.server is not None:
            self.server.shutdown()
            self.server.server_close()
            self.server = None
        s = self._saved
        core.CFG.clear()
        core.CFG.update(s["CFG"])
        core.CONFIG_PATH = s["CONFIG_PATH"]
        core.API_KEY = s["API_KEY"]
        core.ADMIN_KEY = s["ADMIN_KEY"]
        core.UP_HOST = s["UP_HOST"]
        core.UP_PORT = s["UP_PORT"]
        core.BANS.clear()
        core.BANS.update(s["BANS"])
        core.FAILS.clear()
        core.FAILS.update(s["FAILS"])
        core.CLIENTS.clear()
        core.CLIENTS.update(s["CLIENTS"])
        core.INBOX.clear()
        core.INBOX.update(s["INBOX"])
        core.STATS.clear()
        core.STATS.update(s["STATS"])
        core.HEALTH_CACHE.clear()
        core.HEALTH_CACHE.update(s["HEALTH_CACHE"])
        core.TUNNEL_STATE.clear()
        core.TUNNEL_STATE.update(s["TUNNEL_STATE"])
        core.TUNNEL_LOG[:] = s["TUNNEL_LOG"]
        core.TUNNEL_FILE = s["TUNNEL_FILE"]
        core.RUNTIME.clear()
        core.RUNTIME.update(s["RUNTIME"])
        core._IP_USAGE.clear()
        core._IP_USAGE.update(s["_IP_USAGE"])

    def start_gateway(self):
        self.server = core._FastHTTPServer(("127.0.0.1", 0), core.Handler)
        self.port = self.server.server_address[1]
        thread = threading.Thread(target=self.server.serve_forever,
                                  kwargs={"poll_interval": 0.02}, daemon=True)
        thread.start()
        return self.port

    def start_stub(self, responder):
        stub = StubHTTPServer(responder)
        self.addCleanup(stub.close)
        return stub

    def start_gateway_server_stub(self, responder):
        stub = self.start_stub(responder)
        core.UP_HOST = "127.0.0.1"
        core.UP_PORT = stub.port
        return stub

    def request(self, method, path, body=None, headers=None):
        hdrs = dict(headers or {})
        if isinstance(body, (dict, list)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
            hdrs.setdefault("Content-Type", "application/json")
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        try:
            conn.request(method, path, body=body, headers=hdrs)
            resp = conn.getresponse()
            data = resp.read()
            return resp.status, {k.lower(): v for k, v in resp.getheaders()}, data
        finally:
            conn.close()

    def api_headers(self, ip=None, extra=None):
        headers = {"X-API-Key": core.API_KEY}
        if ip is not None:
            headers["CF-Connecting-IP"] = ip
        if extra:
            headers.update(extra)
        return headers

    def admin_headers(self, ip=None, extra=None):
        headers = {"X-Admin-Key": core.ADMIN_KEY}
        if ip is not None:
            headers["CF-Connecting-IP"] = ip
        if extra:
            headers.update(extra)
        return headers


# --------------------------------------------------------------------------- P0-3

class LocalTrustTests(GatewayCase):
    class Peer:
        def __init__(self, addr, headers=None, key="test-api-key", path="/"):
            self.client_address = (addr, 1234)
            self.headers = dict(headers or {})
            self.path = path
            self._test_key = key
            self.command = "GET"

        def _proxied(self):
            return core.Handler._proxied(self)

        def _forwarded_identity(self):
            return core.Handler._forwarded_identity(self)

        def _direct_local(self):
            return core.Handler._direct_local(self)

        def _key(self):
            return self._test_key

        def _admin_key(self):
            return core.Handler._admin_key(self)

    def test_direct_local_is_loopback_only(self):
        self.assertTrue(self.Peer("127.0.0.1")._direct_local())
        self.assertTrue(self.Peer("::1")._direct_local())
        self.assertFalse(self.Peer("192.168.1.50")._direct_local())
        self.assertFalse(self.Peer("203.0.113.9")._direct_local())
        self.assertFalse(self.Peer("127.0.0.1", {"X-Forwarded-For": "203.0.113.9"})._direct_local())

    def test_api_key_ok_rejects_lan_peer_when_remote_disabled(self):
        core.CFG["allow_remote"] = False
        self.assertFalse(core.Handler._api_key_ok(self.Peer("192.168.1.50")))
        self.assertTrue(core.Handler._api_key_ok(self.Peer("127.0.0.1")))
        core.CFG["allow_remote"] = True
        self.assertTrue(core.Handler._api_key_ok(self.Peer("192.168.1.50")))

    def test_query_key_fallback_is_loopback_direct_only(self):
        key = core.ADMIN_KEY
        self.assertEqual(self.Peer("127.0.0.1", path="/admin?key=" + key)._admin_key(), key)
        self.assertEqual(self.Peer("192.168.1.50", path="/admin?key=" + key)._admin_key(), "")
        self.assertEqual(self.Peer("127.0.0.1", {"X-Forwarded-For": "127.0.0.1"},
                                   path="/admin?key=" + key)._admin_key(), "")

    def test_reveal_flags_are_loopback_direct_only(self):
        core.CFG["trust_proxy_headers"] = True
        core.CFG["cloud_api"] = {"base_url": "http://127.0.0.1:9/v1", "api_key": "cloud-secret",
                                 "model": "m", "kind": "openai", "agent_id": "", "max_tokens": 0}
        core.CFG["cloud_providers"] = [{"id": "p1", "label": "P", "kind": "openai",
                                        "base_url": "http://127.0.0.1:9/v1", "models": ["m"],
                                        "api_key": "prov-secret", "agent_id": "", "max_tokens": 0}]
        core.CFG["cloud_active"] = "p1"
        self.start_gateway()

        status, _, body = self.request("GET", "/admin/providers?reveal=1", headers=self.admin_headers())
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["providers"][0]["api_key"], "prov-secret")
        status, _, body = self.request("GET", "/admin/providers", headers=self.admin_headers())
        self.assertEqual(json.loads(body)["providers"][0]["api_key"], "")

        status, _, body = self.request("GET", "/admin/cloud?reveal=1", headers=self.admin_headers())
        self.assertEqual(json.loads(body).get("api_key"), "cloud-secret")
        status, _, body = self.request("GET", "/admin/network?reveal=1", headers=self.admin_headers())
        self.assertEqual(json.loads(body).get("host_password"), "password-long-enough")

        for forwarded in ({"CF-Connecting-IP": "198.51.100.7"}, {"X-Forwarded-For": "127.0.0.1"}):
            headers = self.admin_headers(extra=forwarded)
            _, _, body = self.request("GET", "/admin/providers?reveal=1", headers=headers)
            self.assertEqual(json.loads(body)["providers"][0]["api_key"], "")
            _, _, body = self.request("GET", "/admin/cloud?reveal=1", headers=headers)
            self.assertEqual(json.loads(body).get("api_key", ""), "")
            _, _, body = self.request("GET", "/admin/network?reveal=1", headers=headers)
            self.assertEqual(json.loads(body).get("host_password", ""), "")

        status, _, _ = self.request("GET", "/admin?key=" + core.ADMIN_KEY)
        self.assertEqual(status, 200)
        status, _, _ = self.request("GET", "/admin?key=" + core.ADMIN_KEY,
                                    headers={"X-Forwarded-For": "127.0.0.1"})
        self.assertEqual(status, 401)

    def test_inbox_requires_valid_key_and_honors_ban(self):
        core.CFG["trust_proxy_headers"] = True
        self.start_gateway()
        status, _, _ = self.request("GET", "/api/inbox", headers={"CF-Connecting-IP": "198.51.100.1"})
        self.assertEqual(status, 401)
        status, _, _ = self.request("GET", "/api/inbox", headers=self.api_headers("198.51.100.1"))
        self.assertEqual(status, 200)
        core.BANS["198.51.100.1"] = (time.time() + 60, "test")
        status, _, _ = self.request("GET", "/api/inbox", headers=self.api_headers("198.51.100.1"))
        self.assertEqual(status, 429)
        status, _, _ = self.request("GET", "/api/inbox", headers=self.api_headers("198.51.100.2"))
        self.assertEqual(status, 200)
        # Turning remote sharing off rejects even a valid key from a forwarded (remote) peer.
        status, _, _ = self.request("GET", "/api/inbox",
                                    headers=self.api_headers("198.51.100.2"))
        core.CFG["allow_remote"] = False
        status, _, _ = self.request("GET", "/api/inbox", headers=self.api_headers("198.51.100.2"))
        self.assertEqual(status, 401)


# --------------------------------------------------------------------------- P1-5

class DisconnectBanTests(GatewayCase):
    def test_disconnect_bans_only_the_removed_client(self):
        core.CFG["trust_proxy_headers"] = True
        self.start_gateway()
        core.touch_client("198.51.100.1", "A")
        core.touch_client("198.51.100.2", "B")

        status, _, body = self.request("POST", "/admin/clients/disconnect",
                                       body={"ip": "198.51.100.1"}, headers=self.admin_headers())
        self.assertEqual(status, 200, body)
        self.assertNotIn("198.51.100.1", core.CLIENTS)
        self.assertIn("198.51.100.2", core.CLIENTS)
        rec = core.banned("198.51.100.1")
        self.assertIsNotNone(rec)
        self.assertGreater(rec[0], time.time())
        self.assertIsNone(core.banned("198.51.100.2"))

        for method, path, body_obj in (
                ("GET", "/api/inbox", None),
                ("GET", "/api/tags", None),
                ("POST", "/api/chat", {"model": "m", "messages": [{"role": "user", "content": "hi"}]}),
                ("POST", "/v1/chat/completions", {"model": "m", "messages": [{"role": "user", "content": "hi"}]}),
                ("POST", "/v1/messages", {"model": "m", "messages": [{"role": "user", "content": "hi"}]})):
            status, _, _ = self.request(method, path, body=body_obj, headers=self.api_headers("198.51.100.1"))
            self.assertEqual(status, 429, (path, status))

        status, _, _ = self.request("GET", "/api/inbox", headers=self.api_headers("198.51.100.2"))
        self.assertEqual(status, 200)

        # After the existing BAN_SECONDS expiry the IP is allowed again.
        core.BANS["198.51.100.1"] = (time.time() - 1, "disconnected")
        status, _, _ = self.request("GET", "/api/inbox", headers=self.api_headers("198.51.100.1"))
        self.assertEqual(status, 200)
        self.assertNotIn("198.51.100.1", core.BANS)


# --------------------------------------------------------------------------- P1-6

class _FakeUpstreamConn:
    def __init__(self):
        self.closed = False

    def close(self):
        self.closed = True


class _FakeUpstreamResp:
    status = 200

    def __init__(self, lines):
        self.lines = list(lines)
        self.reads = 0

    def readline(self):
        self.reads += 1
        if self.reads > 1000:
            raise AssertionError("gateway kept reading upstream after client disconnect")
        if not self.lines:
            return b""
        return self.lines.pop(0)

    def read(self, n=-1):
        return b""

    def getheader(self, name, default=""):
        return default


class _BrokenWFile:
    def __init__(self):
        self.writes = 0

    def write(self, data):
        self.writes += 1
        raise BrokenPipeError("client closed")

    def flush(self):
        pass


class ClientDisconnectTests(GatewayCase):
    def test_sse_propagates_disconnect(self):
        fake = type("Fake", (), {})()
        fake.wfile = _BrokenWFile()
        with self.assertRaises(BrokenPipeError):
            core.Handler._sse(fake, {"choices": []})

    def test_streaming_tools_path_stops_reading_and_closes_upstream(self):
        lines = [json.dumps({"message": {"content": "chunk"}, "done": False}).encode() + b"\n"
                 for _ in range(120)]
        conn = _FakeUpstreamConn()
        resp = _FakeUpstreamResp(lines)
        handler = core.Handler.__new__(core.Handler)
        handler.client_address = ("127.0.0.1", 5050)
        handler.headers = {}
        handler.path = "/v1/chat/completions"
        handler.command = "POST"
        handler.request_version = "HTTP/1.1"
        handler.wfile = _BrokenWFile()
        handler.close_connection = False
        handler.send_response = lambda *a, **k: None
        handler.send_header = lambda *a, **k: None
        handler.end_headers = lambda *a, **k: None
        handler._record_conversation = lambda *a, **k: None
        payload = {"model": "m", "stream": True, "messages": [{"role": "user", "content": "hi"}],
                   "tools": [{"type": "function", "function": {"name": "t", "parameters": {"type": "object"}}}]}
        with mock.patch.object(core, "_open_upstream", return_value=(conn, resp)), \
                mock.patch.object(core, "_apply_compat", lambda p, ua, path: (p, "openai")):
            core.Handler._openai_tools_inner(handler, payload, "test-agent")
        self.assertTrue(conn.closed, "upstream connection must be closed on client write failure")
        self.assertLessEqual(resp.reads, 2, "gateway must stop reading upstream after client disconnect")


# --------------------------------------------------------------------------- P1-2

class OllamaMessageAdapterTests(GatewayCase):
    def test_to_ollama_messages_second_tool_round_and_images(self):
        messages = [
            {"role": "user", "content": "weather?"},
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "call_1", "type": "function",
                 "function": {"name": "get_weather", "arguments": "{\"city\": \"Paris\"}"}}]},
            {"role": "tool", "tool_call_id": "call_1", "name": "get_weather", "content": "sunny"},
            {"role": "tool", "tool_call_id": "call_1", "content": "again"},
            {"role": "user", "content": [
                {"type": "text", "text": "what is this"},
                {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}},
                {"type": "image_url", "image_url": {"url": "https://example.test/a.jpg"}}]},
        ]
        rows = core.to_ollama_messages(messages)
        self.assertEqual(rows[1], {"role": "assistant", "content": "", "tool_calls": [
            {"function": {"name": "get_weather", "arguments": {"city": "Paris"}}}]})
        self.assertNotIn("id", rows[1]["tool_calls"][0])
        self.assertEqual(rows[2], {"role": "tool", "content": "sunny", "tool_name": "get_weather"})
        self.assertEqual(rows[3], {"role": "tool", "content": "again", "tool_name": "get_weather"})
        self.assertNotIn("tool_call_id", rows[2])
        self.assertEqual(rows[4], {"role": "user", "content": "what is this",
                                   "images": ["AAAA", "https://example.test/a.jpg"]})

    def _ollama_stub(self, stream=False):
        def responder(handler, record):
            if record["path"] == "/api/chat":
                if stream:
                    data = b'{"message":{"role":"assistant","content":"hi"},"done":true}\n'
                    handler.send_response(200)
                    handler.send_header("Content-Type", "application/x-ndjson")
                    handler.send_header("Content-Length", str(len(data)))
                    handler.send_header("Connection", "close")
                    handler.end_headers()
                    handler.wfile.write(data)
                    handler.wfile.flush()
                    handler.close_connection = True
                else:
                    send_json(handler, {"message": {"role": "assistant", "content": "ok"}, "done": True})
            else:
                send_json(handler, {"error": "unexpected"}, 404)
        return self.start_gateway_server_stub(responder)

    def test_openai_tools_path_sends_ollama_shaped_request(self):
        stub = self._ollama_stub(stream=False)
        self.start_gateway()
        payload = {
            "model": "llama3",
            "stream": False,
            "messages": [
                {"role": "user", "content": "weather?"},
                {"role": "assistant", "content": "", "tool_calls": [
                    {"id": "call_1", "type": "function",
                     "function": {"name": "get_weather", "arguments": "{\"city\": \"Paris\"}"}}]},
                {"role": "tool", "tool_call_id": "call_1", "content": "sunny"},
                {"role": "user", "content": [
                    {"type": "text", "text": "what is this"},
                    {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}}]},
            ],
            "tools": [{"type": "function", "function": {
                "name": "get_weather", "description": "w",
                "parameters": {"type": "object", "properties": {"city": {"type": "string"}}}}}],
        }
        status, _, body = self.request("POST", "/v1/chat/completions", body=payload,
                                       headers=self.api_headers())
        self.assertEqual(status, 200, body)
        self.assertEqual(len(stub.requests), 1)
        sent = stub.requests[0]
        self.assertEqual(sent["path"], "/api/chat")
        native = sent["json"]
        self.assertEqual(native["messages"][1], {"role": "assistant", "content": "", "tool_calls": [
            {"function": {"name": "get_weather", "arguments": {"city": "Paris"}}}]})
        self.assertEqual(native["messages"][2], {"role": "tool", "content": "sunny",
                                                 "tool_name": "get_weather"})
        self.assertNotIn("tool_call_id", native["messages"][2])
        self.assertEqual(native["messages"][3], {"role": "user", "content": "what is this",
                                                 "images": ["AAAA"]})
        self.assertEqual(native["tools"], payload["tools"])

    def test_anthropic_adapter_sends_ollama_shaped_request(self):
        stub = self._ollama_stub(stream=True)
        self.start_gateway()
        payload = {
            "model": "claude-x",
            "max_tokens": 100,
            "messages": [
                {"role": "user", "content": "read a"},
                {"role": "assistant", "content": [
                    {"type": "text", "text": "reading"},
                    {"type": "tool_use", "id": "t1", "name": "fs.read", "input": {"path": "a"}}]},
                {"role": "user", "content": [
                    {"type": "tool_result", "tool_use_id": "t1", "content": "data"},
                    {"type": "text", "text": "and look"},
                    {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": "BBBB"}}]},
            ],
            "tools": [{"name": "fs.read", "description": "r",
                       "input_schema": {"type": "object", "properties": {"path": {"type": "string"}}}}],
        }
        status, _, body = self.request("POST", "/v1/messages", body=payload, headers=self.api_headers())
        self.assertEqual(status, 200, body)
        self.assertEqual(len(stub.requests), 1)
        native = stub.requests[0]["json"]
        self.assertEqual(native["messages"][1]["tool_calls"], [
            {"function": {"name": "fs.read", "arguments": {"path": "a"}}}])
        tool_row = native["messages"][2]
        self.assertEqual(tool_row, {"role": "tool", "content": "data", "tool_name": "fs.read"})
        self.assertNotIn("tool_call_id", tool_row)
        user_row = native["messages"][3]
        self.assertEqual(user_row["role"], "user")
        self.assertEqual(user_row["content"], "and look")
        self.assertEqual(user_row["images"], ["BBBB"])


# --------------------------------------------------------------------------- P1-1

def openai_cloud_responder(handler, record):
    if record["path"].endswith("/chat/completions"):
        send_sse(handler, [
            'data: {"id":"c1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"Hello "}}]}\n\n',
            'data: {"id":"c1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"cloud"},"finish_reason":"stop"}]}\n\n',
            'data: {"id":"c1","object":"chat.completion.chunk","choices":[],"usage":{"prompt_tokens":5,"completion_tokens":2}}\n\n',
            'data: [DONE]\n\n',
        ])
    else:
        send_json(handler, {"error": "unexpected path " + record["path"]}, 404)


def anthropic_cloud_responder(handler, record):
    if record["path"].endswith("/messages"):
        send_sse(handler, [
            'event: message_start\ndata: {"type":"message_start","message":{"id":"msg1","type":"message","role":"assistant","model":"claude-cloud","content":[],"usage":{"input_tokens":7,"output_tokens":0}}}\n\n',
            'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Hi from claude"}}\n\n',
            'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
            'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":3}}\n\n',
            'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ])
    else:
        send_json(handler, {"error": "unexpected path " + record["path"]}, 404)


class CloudRoutingTests(GatewayCase):
    def _configure_cloud(self, stub, kind="openai", model="cloud-model", key="sk-cloud", models=None):
        base = "http://127.0.0.1:%d" % stub.port
        core.CFG["chat_source"] = "cloud"
        core.CFG["cloud_active"] = "p1"
        core.CFG["cloud_api"] = {"base_url": base, "api_key": key, "model": model,
                                 "kind": kind, "agent_id": "", "max_tokens": 0}
        core.CFG["cloud_providers"] = [{
            "id": "p1", "label": "Stub", "kind": kind, "base_url": base,
            "models": list(models or [model]), "api_key": key, "agent_id": "", "max_tokens": 0,
        }]
        core.HEALTH_CACHE["payload"] = None
        core.HEALTH_CACHE["at"] = 0.0

    def _sse_text(self, body):
        text_parts = []
        for line in body.decode("utf-8", "ignore").splitlines():
            if not line.startswith("data: "):
                continue
            payload = line[6:].strip()
            if not payload or payload == "[DONE]":
                continue
            obj = json.loads(payload)
            for choice in obj.get("choices") or []:
                delta = choice.get("delta") or {}
                if delta.get("content"):
                    text_parts.append(delta["content"])
        return "".join(text_parts)

    def test_health_and_tags_report_cloud_backend(self):
        cloud = self.start_stub(openai_cloud_responder)

        def local(handler, record):
            if record["path"] == "/api/tags":
                send_json(handler, {"models": [{"name": "local-only"}]})
            else:
                send_json(handler, {"models": []}, 404)
        local_stub = self.start_gateway_server_stub(local)
        self._configure_cloud(cloud, models=["cloud-model", "cloud-model-2"])
        self.start_gateway()

        status, _, body = self.request("GET", "/health")
        self.assertEqual(status, 200)
        health = json.loads(body)
        self.assertEqual(health["backend"], "cloud")
        self.assertTrue(health["ready"])
        self.assertTrue(health["cloud"]["active"])
        self.assertTrue(health["cloud"]["configured"])
        self.assertEqual(health["cloud"]["kind"], "openai")
        self.assertEqual(health["cloud"]["model"], "cloud-model")
        self.assertEqual(health["models"], 2)
        self.assertFalse(health["ollama"], "the local Ollama flag stays truthful")

        before = len([r for r in local_stub.requests if r["path"] == "/api/tags"])
        status, _, body = self.request("GET", "/api/tags", headers=self.api_headers())
        self.assertEqual(status, 200, body)
        tags = json.loads(body)
        self.assertEqual(tags["backend"], "cloud")
        self.assertEqual([m["name"] for m in tags["models"]], ["cloud-model", "cloud-model-2"])
        after = len([r for r in local_stub.requests if r["path"] == "/api/tags"])
        self.assertEqual(before, after, "cloud /api/tags must not fall through to Ollama")

    def test_cloud_openai_chat_stream_and_nonstream_use_selected_provider(self):
        cloud = self.start_stub(openai_cloud_responder)
        self._configure_cloud(cloud)
        self.start_gateway()
        messages = [{"role": "user", "content": "hi"}]
        tools = [{"type": "function", "function": {
            "name": "get_weather", "description": "w",
            "parameters": {"type": "object", "properties": {"city": {"type": "string"}}}}}]
        payload = {"model": "cloud-model", "stream": True, "messages": messages,
                   "tools": tools, "temperature": 0.2}
        status, headers, body = self.request("POST", "/v1/chat/completions", body=payload,
                                             headers=self.api_headers())
        self.assertEqual(status, 200, body)
        self.assertIn("text/event-stream", headers.get("content-type", ""))
        self.assertIn(b"data: [DONE]", body)
        self.assertEqual(self._sse_text(body), "Hello cloud")
        sent = cloud.requests[-1]
        self.assertEqual(sent["path"], "/v1/chat/completions")
        self.assertEqual(sent["headers"].get("authorization"), "Bearer sk-cloud")
        self.assertEqual(sent["json"]["model"], "cloud-model")
        self.assertTrue(sent["json"]["stream"])
        self.assertEqual(sent["json"]["messages"], messages)
        self.assertEqual(sent["json"]["tools"], tools)
        self.assertEqual(sent["json"]["temperature"], 0.2)

        status, _, body = self.request("POST", "/v1/chat/completions",
                                       body={**payload, "stream": False}, headers=self.api_headers())
        self.assertEqual(status, 200, body)
        completion = json.loads(body)
        self.assertEqual(completion["object"], "chat.completion")
        self.assertEqual(completion["choices"][0]["message"]["content"], "Hello cloud")
        self.assertEqual(completion["usage"]["prompt_tokens"], 5)
        self.assertEqual(completion["usage"]["completion_tokens"], 2)
        self.assertEqual(completion["usage"]["total_tokens"], 7)

    def test_cloud_anthropic_kind_for_openai_and_anthropic_guests(self):
        cloud = self.start_stub(anthropic_cloud_responder)
        self._configure_cloud(cloud, kind="anthropic", model="claude-cloud", key="sk-ant")
        self.start_gateway()
        payload = {
            "model": "claude-cloud", "stream": True,
            "messages": [
                {"role": "system", "content": "be nice"},
                {"role": "user", "content": "weather?"},
                {"role": "assistant", "content": "", "tool_calls": [
                    {"id": "call_1", "type": "function",
                     "function": {"name": "get_weather", "arguments": "{\"city\":\"Paris\"}"}}]},
                {"role": "tool", "tool_call_id": "call_1", "content": "sunny"},
                {"role": "user", "content": "and now?"},
            ],
            "tools": [{"type": "function", "function": {
                "name": "get_weather", "description": "w",
                "parameters": {"type": "object", "properties": {"city": {"type": "string"}}}}}],
        }
        status, _, body = self.request("POST", "/v1/chat/completions", body=payload,
                                       headers=self.api_headers())
        self.assertEqual(status, 200, body)
        self.assertEqual(self._sse_text(body), "Hi from claude")
        sent = cloud.requests[-1]
        self.assertEqual(sent["path"], "/v1/messages")
        self.assertEqual(sent["headers"].get("x-api-key"), "sk-ant")
        self.assertEqual(sent["headers"].get("anthropic-version"), "2023-06-01")
        sent_body = sent["json"]
        self.assertEqual(sent_body["model"], "claude-cloud")
        self.assertTrue(sent_body["stream"])
        self.assertEqual(sent_body["system"], "be nice")
        self.assertEqual(sent_body["tools"][0]["name"], "get_weather")
        self.assertEqual(sent_body["tools"][0]["input_schema"]["type"], "object")
        self.assertEqual(sent_body["messages"][0]["role"], "user")
        self.assertEqual(sent_body["messages"][0]["content"], [{"type": "text", "text": "weather?"}])
        assistant = sent_body["messages"][1]
        self.assertEqual(assistant["role"], "assistant")
        self.assertEqual(assistant["content"][0], {"type": "tool_use", "id": "call_1",
                                                   "name": "get_weather", "input": {"city": "Paris"}})
        user2 = sent_body["messages"][2]
        self.assertEqual(user2["role"], "user")
        self.assertEqual(user2["content"][0], {"type": "tool_result", "tool_use_id": "call_1",
                                               "content": "sunny"})
        self.assertEqual(user2["content"][-1], {"type": "text", "text": "and now?"})

        # Anthropic guest path against an Anthropic cloud provider.
        before = len(cloud.requests)
        anth_payload = {"model": "claude-cloud", "max_tokens": 64,
                        "messages": [{"role": "user", "content": "hello"}]}
        status, headers, body = self.request("POST", "/v1/messages", body=anth_payload,
                                             headers=self.api_headers())
        self.assertEqual(status, 200, body)
        self.assertIn(b"Hi from claude", body)
        self.assertIn(b"message_stop", body)
        self.assertEqual(len(cloud.requests), before + 1)
        sent2 = cloud.requests[-1]
        self.assertEqual(sent2["path"], "/v1/messages")
        self.assertEqual(sent2["json"]["max_tokens"], 64)
        self.assertEqual(sent2["json"]["stream"], True)
        self.assertEqual(sent2["json"]["model"], "claude-cloud")
        self.assertEqual(sent2["json"]["messages"], [{"role": "user", "content": "hello"}])

    def test_cloud_ollama_chat_route(self):
        cloud = self.start_stub(openai_cloud_responder)
        self._configure_cloud(cloud)
        self.start_gateway()
        status, _, body = self.request(
            "POST", "/api/chat",
            body={"model": "cloud-model", "stream": False,
                  "messages": [{"role": "user", "content": "hi"}]},
            headers=self.api_headers())
        self.assertEqual(status, 200, body)
        result = json.loads(body)
        self.assertTrue(result["done"])
        self.assertEqual(result["message"]["content"], "Hello cloud")
        sent = cloud.requests[-1]
        self.assertEqual(sent["path"], "/v1/chat/completions")
        self.assertEqual(sent["json"]["messages"], [{"role": "user", "content": "hi"}])

    def test_misconfigured_cloud_never_falls_back_to_local(self):
        def local(handler, record):
            send_json(handler, {"error": "must not be called"}, 500)
        local_stub = self.start_gateway_server_stub(local)
        core.CFG["chat_source"] = "cloud"
        core.CFG["cloud_api"] = {"base_url": "", "api_key": "", "model": "",
                                 "kind": "openai", "agent_id": "", "max_tokens": 0}
        core.CFG["cloud_providers"] = []
        core.HEALTH_CACHE["payload"] = None
        self.start_gateway()
        status, _, body = self.request("GET", "/health")
        health = json.loads(body)
        self.assertEqual(health["backend"], "cloud")
        self.assertFalse(health["ready"])
        self.assertFalse(health["cloud"]["configured"])
        status, _, body = self.request("POST", "/v1/chat/completions",
                                       body={"model": "m", "messages": [{"role": "user", "content": "hi"}]},
                                       headers=self.api_headers())
        self.assertEqual(status, 503, body)
        self.assertEqual(json.loads(body)["error"]["code"], "cloud_not_configured")
        status, _, body = self.request("GET", "/api/tags", headers=self.api_headers())
        self.assertEqual(status, 503, body)
        self.assertEqual([r for r in local_stub.requests if r["method"] == "POST"], [])

    def test_local_backend_health_and_tags_unchanged(self):
        def local(handler, record):
            if record["path"] == "/api/version":
                send_json(handler, {"version": "0.8.0"})
            elif record["path"] == "/api/tags":
                send_json(handler, {"models": [{"name": "local-model"}]})
            elif record["path"] == "/api/ps":
                send_json(handler, {"models": []})
            else:
                send_json(handler, {}, 404)
        self.start_gateway_server_stub(local)
        self.start_gateway()
        status, _, body = self.request("GET", "/health")
        health = json.loads(body)
        self.assertEqual(health["backend"], "local")
        self.assertTrue(health["ollama"])
        self.assertTrue(health["ready"])
        self.assertEqual(health["models"], 1)
        status, _, body = self.request("GET", "/api/tags", headers=self.api_headers())
        self.assertEqual(status, 200, body)
        self.assertEqual(json.loads(body)["models"][0]["name"], "local-model")


# --------------------------------------------------------------------------- P2-2

class EditableConfigTests(GatewayCase):
    def test_allow_remote_via_config_rotates_key_and_validates_tool_policy(self):
        self.start_gateway()
        old_key = core.API_KEY
        status, _, body = self.request("POST", "/admin/config", body={"allow_remote": False},
                                       headers=self.admin_headers())
        self.assertEqual(status, 200, body)
        result = json.loads(body)
        self.assertTrue(result.get("rotated"))
        new_key = result.get("api_key")
        self.assertTrue(new_key and new_key != old_key)
        self.assertEqual(core.API_KEY, new_key)
        self.assertFalse(core.CFG["allow_remote"])
        status, _, _ = self.request("GET", "/api/inbox", headers={"X-API-Key": old_key})
        self.assertEqual(status, 401)
        status, _, _ = self.request("GET", "/api/inbox", headers={"X-API-Key": new_key})
        self.assertEqual(status, 200)

        status, _, body = self.request("POST", "/admin/config", body={"tool_policy": "everything"},
                                       headers=self.admin_headers())
        self.assertEqual(status, 200, body)
        result = json.loads(body)
        self.assertIn("tool_policy", result["rejected"])
        self.assertEqual(core.CFG["tool_policy"], "workspace")
        status, _, body = self.request("POST", "/admin/config", body={"tool_policy": "READ"},
                                       headers=self.admin_headers())
        result = json.loads(body)
        self.assertEqual(result["changed"].get("tool_policy"), "read")
        self.assertEqual(core.CFG["tool_policy"], "read")

    def test_max_body_mb_takes_effect_without_restart(self):
        self.start_gateway()
        status, _, body = self.request("POST", "/admin/config", body={"max_body_mb": 1},
                                       headers=self.admin_headers())
        self.assertEqual(status, 200, body)
        self.assertEqual(core.CFG["max_body_mb"], 1)
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            conn.putrequest("POST", "/api/chat")
            conn.putheader("X-API-Key", core.API_KEY)
            conn.putheader("Content-Type", "application/json")
            conn.putheader("Content-Length", str(1100 * 1024))
            conn.endheaders()
            resp = conn.getresponse()
            self.assertEqual(resp.status, 413)
            resp.read()
        finally:
            conn.close()

    def test_online_timeout_takes_effect_without_restart(self):
        core.touch_client("198.51.100.9", "ua")
        core.CLIENTS["198.51.100.9"]["last_seen"] = time.time() - 5
        core.CFG["online_timeout_s"] = 1
        snap = {c["ip"]: c for c in core.clients_snapshot()}
        self.assertFalse(snap["198.51.100.9"]["online"])
        core.CFG["online_timeout_s"] = 30
        snap = {c["ip"]: c for c in core.clients_snapshot()}
        self.assertTrue(snap["198.51.100.9"]["online"])


# --------------------------------------------------------------------------- P2-3

class _FakeTunnelProc:
    def __init__(self, pid=1234, stdout=b""):
        self.pid = pid
        self.stdout = io.BytesIO(stdout)
        self.terminated = 0

    def poll(self):
        return None

    def terminate(self):
        self.terminated += 1


class TunnelConcurrencyTests(GatewayCase):
    def setUp(self):
        super().setUp()
        core.TUNNEL_STATE["watchdog"] = True

    def test_concurrent_start_spawns_only_one_cloudflared(self):
        spawns = []
        lock = threading.Lock()

        def fake_popen(*args, **kwargs):
            time.sleep(0.08)
            with lock:
                proc = _FakeTunnelProc(pid=2000 + len(spawns))
                spawns.append(proc)
            return proc

        barrier = threading.Barrier(2)
        results = []
        errors = []

        def worker():
            try:
                barrier.wait()
                results.append(core.start_tunnel())
            except Exception as exc:  # pragma: no cover - failure detail
                errors.append(exc)

        with mock.patch.object(core, "_cloudflared_path", return_value="cloudflared.exe"), mock.patch.object(core.subprocess, "Popen", side_effect=fake_popen):
            threads = [threading.Thread(target=worker) for _ in range(2)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join(timeout=5)
        self.assertEqual(errors, [])
        self.assertEqual(len(spawns), 1)
        self.assertEqual(len(results), 2)
        self.assertIs(core.TUNNEL_STATE["proc"], spawns[0])
        core.stop_tunnel()
        self.assertEqual(spawns[0].terminated, 1)
        self.assertIsNone(core.TUNNEL_STATE["proc"])
        self.assertEqual(core.TUNNEL_STATE["state"], "off")

    def test_stale_pump_cannot_write_url_after_stop_or_restart(self):
        old_proc = _FakeTunnelProc(pid=101, stdout=b"https://old.trycloudflare.com\n")
        new_proc = _FakeTunnelProc(pid=202)
        core.TUNNEL_STATE.update({"proc": new_proc, "generation": 6, "stopped": False,
                                  "state": "starting", "url": ""})
        core._tunnel_pump(old_proc, 5)
        self.assertEqual(core.TUNNEL_STATE["url"], "")
        self.assertFalse(os.path.exists(core.TUNNEL_FILE))

        cur_proc = _FakeTunnelProc(pid=303, stdout=b"https://new.trycloudflare.com\n")
        core.TUNNEL_STATE.update({"proc": cur_proc, "generation": 7, "stopped": False,
                                  "state": "starting", "url": ""})
        core._tunnel_pump(cur_proc, 7)
        self.assertEqual(core.TUNNEL_STATE["url"], "https://new.trycloudflare.com")
        self.assertEqual(core.TUNNEL_STATE["state"], "up")
        with open(core.TUNNEL_FILE, encoding="utf-8") as handle:
            self.assertEqual(handle.read(), "https://new.trycloudflare.com")

        generation = core.TUNNEL_STATE["generation"]
        core.stop_tunnel()
        self.assertGreater(core.TUNNEL_STATE["generation"], generation)
        stale_proc = _FakeTunnelProc(pid=404, stdout=b"https://stale.trycloudflare.com\n")
        core.TUNNEL_STATE["proc"] = stale_proc
        core.TUNNEL_STATE["generation"] = generation
        core._tunnel_pump(stale_proc, generation)
        self.assertEqual(core.TUNNEL_STATE["url"], "")
        self.assertFalse(os.path.exists(core.TUNNEL_FILE))


# --------------------------------------------------------------------------- P2-4

class AtomicWriteTests(GatewayCase):
    def test_write_text_atomic_keeps_original_when_replace_fails(self):
        path = os.path.join(self.tmp, "atomic.txt")
        with open(path, "w", encoding="utf-8") as handle:
            handle.write("original")
        with mock.patch.object(core.os, "replace", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                core._write_text_atomic(path, "new content")
        with open(path, encoding="utf-8") as handle:
            self.assertEqual(handle.read(), "original")
        self.assertEqual([n for n in os.listdir(self.tmp) if n.startswith(".hymnix-")], [])
        core._write_text_atomic(path, "updated")
        with open(path, encoding="utf-8") as handle:
            self.assertEqual(handle.read(), "updated")
        self.assertEqual([n for n in os.listdir(self.tmp) if n.startswith(".hymnix-")], [])

    def test_ensure_keys_uses_the_atomic_writer(self):
        cfg = {"api_key": "", "host_password": "", "admin_key": ""}
        with mock.patch.object(core, "_write_text_atomic") as writer:
            result = core._ensure_keys(cfg)
        writer.assert_called_once()
        path, text = writer.call_args.args
        self.assertEqual(path, core.CONFIG_PATH)
        written = json.loads(text)
        self.assertTrue(written["api_key"].startswith("Hymnix"))
        self.assertTrue(written["admin_key"].startswith("HymnixAdmin-"))
        self.assertTrue(written["host_password"])
        self.assertEqual(result["api_key"], written["api_key"])
        self.assertFalse(os.path.exists(core.CONFIG_PATH))

        cfg2 = {"api_key": "", "host_password": "", "admin_key": ""}
        core._ensure_keys(cfg2)
        with open(core.CONFIG_PATH, encoding="utf-8") as handle:
            stored = json.load(handle)
        self.assertEqual(stored["api_key"], cfg2["api_key"])
        self.assertEqual([n for n in os.listdir(self.tmp) if n.startswith(".hymnix-")], [])


if __name__ == "__main__":
    unittest.main()
