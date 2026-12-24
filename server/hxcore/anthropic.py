# -*- coding: utf-8 -*-
"""Anthropic Messages <-> Ollama chat.

A guest that speaks the Anthropic protocol (Claude Code, the Anthropic SDKs) can
then use a model this machine shares. Nothing here executes a tool: the guest
receives tool_use blocks and runs them on its own machine, which is the whole
point of the sharing model — the brain is here, the hands are there.

Pure functions only, so the translation is testable without a server.
"""
from __future__ import annotations

import json
import re


def _text_of(content) -> str:
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ""
    parts = []
    for block in content:
        if isinstance(block, str):
            parts.append(block)
        elif isinstance(block, dict) and block.get("type") == "text":
            parts.append(str(block.get("text") or ""))
    return "\n".join(p for p in parts if p)


class BadRequest(ValueError):
    """The caller sent something the Messages schema does not allow."""


def anthropic_to_upstream(payload: dict, real_model: str) -> dict:
    """Anthropic Messages request -> the shape Ollama's /api/chat takes.

    Raises BadRequest, never TypeError: a malformed body is the caller's mistake
    and has to come back as a 400, not as a 500 with a traceback in the log.
    """
    messages: list[dict] = []

    system = payload.get("system")
    if system is not None and not isinstance(system, (str, list)):
        raise BadRequest("system must be a string or a list of blocks")
    system_text = _text_of(system).strip()
    if system_text:
        messages.append({"role": "system", "content": system_text})

    turns = payload.get("messages")
    if turns is None:
        turns = []
    if not isinstance(turns, list):
        # The container itself is checked too: a scalar here used to reach the loop
        # and raise a TypeError, which came back as a 500 instead of a 400.
        raise BadRequest("messages must be a list")

    tool_names: dict[str, str] = {}
    for turn in turns:
        if not isinstance(turn, dict):
            continue
        role = str(turn.get("role") or "user")
        content = turn.get("content")
        if content is not None and not isinstance(content, (str, list)):
            raise BadRequest("message content must be a string or a list of blocks")
        if isinstance(content, str):
            messages.append({"role": role, "content": content})
            continue
        texts: list[str] = []
        tool_calls: list[dict] = []
        tool_results: list[dict] = []
        images: list[str] = []
        for block in content or []:
            if not isinstance(block, dict):
                continue
            kind = str(block.get("type") or "")
            if kind == "text":
                texts.append(str(block.get("text") or ""))
            elif kind == "image":
                source = block.get("source")
                if isinstance(source, dict):
                    if source.get("type") == "base64" and isinstance(source.get("data"), str):
                        images.append(source["data"])
                    elif isinstance(source.get("url"), str):
                        images.append(source["url"])
            elif kind == "tool_use" and role == "assistant":
                name = str(block.get("name") or "")
                call_id = str(block.get("id") or "")
                if call_id and name:
                    tool_names[call_id] = name
                raw_input = block.get("input")
                arguments = raw_input if isinstance(raw_input, dict) else {}
                # Ollama takes tool-call arguments as an object (providers.ts toOllamaMessages).
                tool_calls.append({"function": {"name": name, "arguments": arguments}})
            elif kind == "tool_result":
                tool_id = str(block.get("tool_use_id") or "")
                result_row: dict = {"role": "tool", "content": _text_of(block.get("content"))}
                tool_name = tool_names.get(tool_id)
                if tool_name:
                    result_row["tool_name"] = tool_name
                tool_results.append(result_row)
        merged = "\n".join(t for t in texts if t)
        if tool_results:
            messages.extend(tool_results)
            if merged or images:
                row = {"role": "user", "content": merged}
                if images:
                    row["images"] = images
                messages.append(row)
            continue
        row: dict = {"role": role, "content": merged}
        if images:
            row["images"] = images
        if tool_calls:
            row["tool_calls"] = tool_calls
            if not merged:
                row["content"] = ""
        messages.append(row)

    body: dict = {"model": real_model, "messages": messages, "stream": True}

    tools = payload.get("tools")
    if tools is not None and not isinstance(tools, list):
        raise BadRequest("tools must be a list")
    if isinstance(tools, list) and tools:
        converted = []
        for tool in tools:
            if not isinstance(tool, dict):
                continue
            name = str(tool.get("name") or "").strip()
            if not name:
                continue
            converted.append({
                "type": "function",
                "function": {
                    "name": name,
                    "description": str(tool.get("description") or ""),
                    "parameters": tool.get("input_schema") or {"type": "object", "properties": {}},
                },
            })
        if converted:
            body["tools"] = converted

    max_tokens = payload.get("max_tokens")
    options = {}
    if isinstance(max_tokens, int) and max_tokens > 0:
        options["num_predict"] = max_tokens
    if isinstance(payload.get("temperature"), (int, float)):
        options["temperature"] = float(payload["temperature"])
    if options:
        body["options"] = options
    return body


def _openai_content_parts(content):
    """OpenAI message content -> (plain text, Anthropic image blocks)."""
    if content is None:
        return "", []
    if isinstance(content, str):
        return content, []
    if not isinstance(content, list):
        return str(content), []
    texts = []
    images = []
    for part in content:
        if isinstance(part, str):
            texts.append(part)
            continue
        if not isinstance(part, dict):
            continue
        ptype = str(part.get("type") or "")
        if ptype in ("text", "input_text", "output_text") or isinstance(part.get("text"), str):
            if isinstance(part.get("text"), str):
                texts.append(part["text"])
        if ptype in ("image_url", "input_image", "image"):
            image_field = part.get("image_url")
            url = None
            if isinstance(image_field, dict):
                url = image_field.get("url")
            elif isinstance(image_field, str):
                url = image_field
            elif isinstance(part.get("url"), str):
                url = part.get("url")
            if isinstance(url, str) and url:
                match = re.match(r"^data:([^;,]+)?(?:;base64)?,(.*)$", url, re.S | re.I)
                if url.lower().startswith("data:") and match:
                    images.append({"type": "image", "source": {
                        "type": "base64",
                        "media_type": match.group(1) or "image/png",
                        "data": match.group(2),
                    }})
                else:
                    images.append({"type": "image", "source": {"type": "url", "url": url}})
    return "\n".join(t for t in texts if t), images


def openai_to_anthropic(payload: dict, real_model: str, max_tokens: int = 0) -> dict:
    """OpenAI Chat Completions body -> Anthropic Messages body (cloud cloud path)."""
    if not isinstance(payload, dict):
        raise BadRequest("body must be an object")
    messages_in = payload.get("messages")
    if messages_in is None:
        messages_in = []
    if not isinstance(messages_in, list):
        raise BadRequest("messages must be a list")
    system_parts: list[str] = []
    turns: list[dict] = []

    def push(role: str, blocks):
        if isinstance(blocks, str):
            if not blocks:
                return
        elif not blocks:
            return
        if turns and turns[-1]["role"] == role:
            last = turns[-1]["content"]
            if isinstance(last, str) and isinstance(blocks, str):
                turns[-1]["content"] = last + "\n\n" + blocks
            else:
                if isinstance(last, str):
                    last = [{"type": "text", "text": last}]
                extra = [{"type": "text", "text": blocks}] if isinstance(blocks, str) else blocks
                turns[-1]["content"] = last + extra
            return
        if isinstance(blocks, str):
            turns.append({"role": role, "content": blocks})
        else:
            turns.append({"role": role, "content": list(blocks)})

    counter = 0
    for message in messages_in:
        if not isinstance(message, dict):
            continue
        role = str(message.get("role") or "user")
        text, images = _openai_content_parts(message.get("content"))
        if role in ("system", "developer"):
            if text:
                system_parts.append(text)
            continue
        if role == "tool":
            tool_result = {"type": "tool_result",
                           "tool_use_id": str(message.get("tool_call_id") or ""),
                           "content": text}
            push("user", [tool_result])
            continue
        if role == "assistant":
            blocks = []
            if text:
                blocks.append({"type": "text", "text": text})
            for call in message.get("tool_calls") or []:
                if not isinstance(call, dict):
                    continue
                fn = call.get("function") if isinstance(call.get("function"), dict) else {}
                name = str(fn.get("name") or "")
                call_id = str(call.get("id") or "") or ("call_%d" % counter)
                counter += 1
                raw_args = fn.get("arguments")
                if isinstance(raw_args, str):
                    try:
                        parsed = json.loads(raw_args) if raw_args.strip() else {}
                    except Exception:
                        parsed = {}
                elif isinstance(raw_args, dict):
                    parsed = raw_args
                else:
                    parsed = {}
                blocks.append({"type": "tool_use", "id": call_id, "name": name,
                               "input": parsed if isinstance(parsed, dict) else {}})
            if blocks:
                push("assistant", blocks)
            continue
        blocks = []
        if text:
            blocks.append({"type": "text", "text": text})
        blocks.extend(images)
        if blocks:
            push("user", blocks)
    if not turns:
        turns.append({"role": "user", "content": "(continue)"})
    if turns[0]["role"] == "assistant":
        turns.insert(0, {"role": "user", "content": "(continue)"})
    body: dict = {"model": real_model, "messages": turns, "stream": True}
    system_text = "\n\n".join(p for p in system_parts if p)
    if system_text:
        body["system"] = system_text
    limit = int(max_tokens or 0)
    if limit <= 0 and isinstance(payload.get("max_tokens"), int) and payload.get("max_tokens") > 0:
        limit = payload["max_tokens"]
    body["max_tokens"] = limit if limit > 0 else 8192
    for key in ("temperature", "top_p"):
        if isinstance(payload.get(key), (int, float)):
            body[key] = payload[key]
    stop = payload.get("stop")
    if isinstance(stop, str) and stop:
        body["stop_sequences"] = [stop]
    elif isinstance(stop, list) and stop:
        body["stop_sequences"] = [str(x) for x in stop if str(x)]
    tools = payload.get("tools")
    if isinstance(tools, list) and tools:
        converted = []
        for tool in tools:
            if not isinstance(tool, dict):
                continue
            fn = tool.get("function") if isinstance(tool.get("function"), dict) else tool
            name = str(fn.get("name") or "").strip()
            if not name:
                continue
            schema = fn.get("parameters")
            converted.append({"name": name, "description": str(fn.get("description") or ""),
                              "input_schema": schema if isinstance(schema, dict) else {"type": "object", "properties": {}}})
        if converted:
            body["tools"] = converted
    choice = payload.get("tool_choice")
    if isinstance(choice, str) and choice in ("auto", "required", "none"):
        mapping = {"auto": {"type": "auto"}, "required": {"type": "any"}, "none": {"type": "auto"}}
        body["tool_choice"] = mapping[choice]
    elif isinstance(choice, dict):
        fn = choice.get("function") if isinstance(choice.get("function"), dict) else {}
        if choice.get("type") == "function" and fn.get("name"):
            body["tool_choice"] = {"type": "tool", "name": str(fn["name"])}
    return body


def anthropic_to_openai(payload: dict, real_model: str, max_tokens: int = 0) -> dict:
    """Anthropic Messages body -> OpenAI Chat Completions body (cloud path)."""
    if not isinstance(payload, dict):
        raise BadRequest("body must be an object")
    turns = payload.get("messages")
    if turns is None:
        turns = []
    if not isinstance(turns, list):
        raise BadRequest("messages must be a list")
    messages: list[dict] = []
    system = payload.get("system")
    if system is not None and not isinstance(system, (str, list)):
        raise BadRequest("system must be a string or a list of blocks")
    system_text = _text_of(system).strip()
    if system_text:
        messages.append({"role": "system", "content": system_text})
    for turn in turns:
        if not isinstance(turn, dict):
            continue
        role = str(turn.get("role") or "user")
        content = turn.get("content")
        if isinstance(content, str):
            messages.append({"role": role if role in ("user", "assistant", "system") else "user", "content": content})
            continue
        if not isinstance(content, list):
            continue
        texts: list[str] = []
        tool_calls: list[dict] = []
        tool_results: list[dict] = []
        images: list[dict] = []
        for block in content:
            if not isinstance(block, dict):
                continue
            kind = str(block.get("type") or "")
            if kind == "text":
                texts.append(str(block.get("text") or ""))
            elif kind == "tool_use":
                name = str(block.get("name") or "")
                call_id = str(block.get("id") or "") or ("call_%d" % len(tool_calls))
                raw_input = block.get("input")
                arguments = json.dumps(raw_input if isinstance(raw_input, dict) else {}, ensure_ascii=False)
                tool_calls.append({"id": call_id, "type": "function",
                                   "function": {"name": name, "arguments": arguments}})
            elif kind == "tool_result":
                result_content = block.get("content")
                if isinstance(result_content, list):
                    result_text = _text_of(result_content)
                elif isinstance(result_content, str):
                    result_text = result_content
                else:
                    result_text = "" if result_content is None else str(result_content)
                tool_results.append({"role": "tool",
                                     "tool_call_id": str(block.get("tool_use_id") or ""),
                                     "content": result_text})
            elif kind == "image":
                source = block.get("source")
                if isinstance(source, dict):
                    if source.get("type") == "base64" and isinstance(source.get("data"), str):
                        images.append({"type": "image_url", "image_url": {"url": "data:%s;base64,%s" % (
                            source.get("media_type") or "image/png", source["data"])}})
                    elif isinstance(source.get("url"), str):
                        images.append({"type": "image_url", "image_url": {"url": source["url"]}})
        merged = "\n".join(t for t in texts if t)
        if tool_results:
            messages.extend(tool_results)
            if merged or images:
                if images:
                    parts = ([{"type": "text", "text": merged}] if merged else []) + images
                    messages.append({"role": "user", "content": parts})
                else:
                    messages.append({"role": "user", "content": merged})
            continue
        if tool_calls:
            messages.append({"role": "assistant", "content": merged if merged else "", "tool_calls": tool_calls})
            continue
        if images:
            parts = ([{"type": "text", "text": merged}] if merged else []) + images
            messages.append({"role": role if role in ("user", "assistant") else "user", "content": parts})
        elif merged or role == "assistant":
            messages.append({"role": role if role in ("user", "assistant", "system") else "user", "content": merged})
    body: dict = {"model": real_model, "messages": messages, "stream": True}
    limit = int(max_tokens or 0)
    if limit <= 0 and isinstance(payload.get("max_tokens"), int) and payload.get("max_tokens") > 0:
        limit = payload["max_tokens"]
    if limit > 0:
        body["max_tokens"] = limit
    for key in ("temperature", "top_p"):
        if isinstance(payload.get(key), (int, float)):
            body[key] = payload[key]
    stops = payload.get("stop_sequences")
    if isinstance(stops, list) and stops:
        body["stop"] = stops
    tools = payload.get("tools")
    if isinstance(tools, list) and tools:
        converted = []
        for tool in tools:
            if not isinstance(tool, dict):
                continue
            name = str(tool.get("name") or "").strip()
            if not name:
                continue
            schema = tool.get("input_schema")
            converted.append({"type": "function", "function": {
                "name": name,
                "description": str(tool.get("description") or ""),
                "parameters": schema if isinstance(schema, dict) else {"type": "object", "properties": {}},
            }})
        if converted:
            body["tools"] = converted
    choice = payload.get("tool_choice")
    if isinstance(choice, dict):
        ctype = choice.get("type")
        if ctype == "auto":
            body["tool_choice"] = "auto"
        elif ctype == "any":
            body["tool_choice"] = "required"
        elif ctype == "tool" and choice.get("name"):
            body["tool_choice"] = {"type": "function", "function": {"name": str(choice["name"])}}
    return body


def _sse(event: str, data: dict) -> str:
    return "event: " + event + "\ndata: " + json.dumps(data, ensure_ascii=False) + "\n\n"


def start_events(model: str, input_tokens: int = 0) -> list[str]:
    return [_sse("message_start", {
        "type": "message_start",
        "message": {
            "id": "msg_hymnix",
            "type": "message",
            "role": "assistant",
            "model": model,
            "content": [],
            "stop_reason": None,
            "stop_sequence": None,
            "usage": {"input_tokens": int(input_tokens), "output_tokens": 0},
        },
    })]


def text_block_start(index: int) -> str:
    return _sse("content_block_start", {"type": "content_block_start", "index": index,
                                        "content_block": {"type": "text", "text": ""}})


def text_delta(index: int, text: str) -> str:
    return _sse("content_block_delta", {"type": "content_block_delta", "index": index,
                                        "delta": {"type": "text_delta", "text": text}})


def thinking_block_start(index: int) -> str:
    return _sse("content_block_start", {"type": "content_block_start", "index": index,
                                        "content_block": {"type": "thinking", "thinking": ""}})


def thinking_delta(index: int, text: str) -> str:
    return _sse("content_block_delta", {"type": "content_block_delta", "index": index,
                                        "delta": {"type": "thinking_delta", "thinking": text}})


def tool_block_start(index: int, call_id: str, name: str) -> str:
    return _sse("content_block_start", {"type": "content_block_start", "index": index,
                                        "content_block": {"type": "tool_use", "id": call_id or "toolu_hymnix",
                                                          "name": name, "input": {}}})


def tool_input_delta(index: int, partial: str) -> str:
    return _sse("content_block_delta", {"type": "content_block_delta", "index": index,
                                        "delta": {"type": "input_json_delta", "partial_json": partial}})


def block_stop(index: int) -> str:
    return _sse("content_block_stop", {"type": "content_block_stop", "index": index})


def finish_events(stop_reason: str, output_tokens: int) -> list[str]:
    return [
        _sse("message_delta", {"type": "message_delta",
                               "delta": {"stop_reason": stop_reason, "stop_sequence": None},
                               "usage": {"output_tokens": int(output_tokens)}}),
        _sse("message_stop", {"type": "message_stop"}),
    ]


def stream_from_ollama(lines, model: str):
    """Consume Ollama NDJSON frames and yield Anthropic SSE strings."""
    index = 0
    text_open = False
    think_open = False
    tool_index = 0
    output_tokens = 0
    produced_text = False
    produced_tools = False
    for raw in lines:
        text = raw.decode("utf-8", "replace").strip() if isinstance(raw, bytes) else str(raw).strip()
        if not text:
            continue
        try:
            frame = json.loads(text)
        except Exception:
            continue
        message = frame.get("message") or {}
        # qwen3 and friends stream their reasoning first; Anthropic has a block for it,
        # so it is forwarded instead of being dropped, and the text block opens later.
        reasoning = str(message.get("thinking") or "")
        if reasoning:
            if not think_open and not text_open:
                think_open = True
                yield thinking_block_start(index)
            if think_open:
                yield thinking_delta(index, reasoning)
        piece = str(message.get("content") or "")
        if piece:
            if think_open:
                yield block_stop(index)
                think_open = False
                index += 1
            if not text_open:
                text_open = True
                yield text_block_start(index)
            produced_text = True
            output_tokens += max(1, len(piece) // 4)
            yield text_delta(index, piece)
        for call in message.get("tool_calls") or []:
            fn = call.get("function") or {}
            name = str(fn.get("name") or "")
            if not name:
                continue
            # A block has to be closed before the next one opens, thinking included:
            # a strict client indexes content blocks, and an unterminated thinking
            # block followed by a tool_use at the same index reads as a corrupt stream.
            if think_open:
                yield block_stop(index)
                think_open = False
                index += 1
            if text_open:
                yield block_stop(index)
                text_open = False
                index += 1
            produced_tools = True
            block_index = index
            call_id = str(call.get("id") or "") or ("toolu_hymnix_" + str(tool_index))
            yield tool_block_start(block_index, call_id, name)
            arguments = fn.get("arguments")
            payload = arguments if isinstance(arguments, str) else json.dumps(arguments or {}, ensure_ascii=False)
            yield tool_input_delta(block_index, payload or "{}")
            yield block_stop(block_index)
            index += 1
            tool_index += 1
        if frame.get("done"):
            break
    if think_open:
        yield block_stop(index)
        think_open = False
        index += 1
    if text_open:
        yield block_stop(index)
    if not produced_text and not produced_tools:
        # An empty answer still needs a well-formed block before the message ends.
        yield text_block_start(0)
        yield text_delta(0, "")
        yield block_stop(0)
    stop = "tool_use" if produced_tools else "end_turn"
    for event in finish_events(stop, max(output_tokens, 1)):
        yield event
